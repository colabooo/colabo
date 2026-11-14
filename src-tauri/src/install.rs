use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

const SKILLS: [(&str, &str); 3] = [
    ("colabo-deck", include_str!("../../skills/colabo-deck/SKILL.md")),
    ("colabo-design", include_str!("../../skills/colabo-design/SKILL.md")),
    ("colabo-motion", include_str!("../../skills/colabo-motion/SKILL.md")),
];

const USAGE: &str = "Usage: colabo install|uninstall [--claude-dir <path>] [--no-mcp]
  install    copy the Colabo skills into <claude-dir>/skills and register the MCP server with Claude Code
  uninstall  remove the Colabo skills and the MCP server registration
  --claude-dir <path>  Claude config dir (default $CLAUDE_CONFIG_DIR, else ~/.claude)
  --no-mcp             skip registering/removing the MCP server";

#[derive(Debug, PartialEq)]
struct Opts {
    claude_dir: Option<PathBuf>,
    mcp: bool,
    help: bool,
}

fn parse(args: &[String]) -> Result<Opts, String> {
    let mut opts = Opts { claude_dir: None, mcp: true, help: false };
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--claude-dir" => match it.next() {
                Some(p) if !p.starts_with("--") => opts.claude_dir = Some(p.into()),
                _ => return Err("--claude-dir needs a path".into()),
            },
            "--no-mcp" => opts.mcp = false,
            "-h" | "--help" => opts.help = true,
            other => return Err(format!("unknown option: {other}")),
        }
    }
    Ok(opts)
}

/// Explicit --claude-dir, else $CLAUDE_CONFIG_DIR, else ~/.claude.
fn resolve_dir(explicit: Option<PathBuf>, env: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    explicit
        .or_else(|| env.filter(|v| !v.is_empty()).map(PathBuf::from))
        .or_else(|| home.map(|h| h.join(".claude")))
}

fn free_backup(path: &Path) -> PathBuf {
    let base = path.with_extension("md.bak");
    let mut bak = base.clone();
    let mut n = 1;
    while bak.exists() {
        bak = PathBuf::from(format!("{}.{n}", base.display()));
        n += 1;
    }
    bak
}

fn install_skills(dir: &Path, log: &mut dyn FnMut(String)) -> io::Result<()> {
    for (name, content) in SKILLS {
        let path = dir.join("skills").join(name).join("SKILL.md");
        match fs::read(&path) {
            Ok(old) if old == content.as_bytes() => {
                log(format!("unchanged {}", path.display()));
                continue;
            }
            Ok(_) => {
                let bak = free_backup(&path);
                fs::rename(&path, &bak)?;
                log(format!("backed up {}", bak.display()));
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => fs::create_dir_all(path.parent().unwrap())?,
            Err(e) => return Err(e),
        }
        fs::write(&path, content)?;
        log(format!("wrote {}", path.display()));
    }
    Ok(())
}

fn uninstall_skills(dir: &Path, log: &mut dyn FnMut(String)) -> io::Result<()> {
    for (name, _) in SKILLS {
        let path = dir.join("skills").join(name);
        if !path.exists() {
            log(format!("not installed {}", path.display()));
            continue;
        }
        let mut baks: Vec<PathBuf> = fs::read_dir(&path)?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("SKILL.md.bak")))
            .collect();
        baks.sort();
        fs::remove_dir_all(&path)?;
        for b in baks {
            log(format!("deleted backup {}", b.display()));
        }
        log(format!("removed {}", path.display()));
    }
    Ok(())
}

fn find_claude() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .flat_map(|dir| names.iter().map(move |n| dir.join(n)))
        .find(|p| p.is_file())
}

struct Claude {
    bin: PathBuf,
    /// Set when --claude-dir was given, so `claude` uses the same config dir.
    config_dir: Option<PathBuf>,
}

impl Claude {
    /// Ok(Err(stderr)) when `claude` ran but failed.
    fn run(&self, args: &[&OsStr]) -> io::Result<Result<(), String>> {
        let mut cmd = Command::new(&self.bin);
        cmd.args(args);
        if let Some(d) = &self.config_dir {
            cmd.env("CLAUDE_CONFIG_DIR", d);
        }
        let out = cmd.output()?;
        Ok(if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        })
    }

    fn remove(&self) -> io::Result<Result<(), String>> {
        self.run(&["mcp", "remove", "--scope", "user", "colabo"].map(OsStr::new))
    }
}

fn quote(exe: &Path) -> String {
    let s = exe.to_string_lossy();
    if cfg!(windows) { format!("\"{s}\"") } else { format!("'{}'", s.replace('\'', r"'\''")) }
}

fn mcp_register(claude: Option<Claude>, exe: &Path, log: &mut dyn FnMut(String)) -> io::Result<()> {
    let Some(claude) = claude else {
        log(format!(
            "Claude Code CLI not found. Register manually:\n  claude mcp add --scope user colabo -- {} mcp",
            quote(exe)
        ));
        return Ok(());
    };
    if claude.remove()?.is_ok() {
        log("removed previous MCP registration".into());
    }
    let args: Vec<&OsStr> = ["mcp", "add", "--scope", "user", "colabo", "--"]
        .map(OsStr::new)
        .into_iter()
        .chain([exe.as_os_str(), OsStr::new("mcp")])
        .collect();
    claude.run(&args)?.map_err(|e| io::Error::other(format!("`claude mcp add` failed: {e}")))?;
    log(format!("registered MCP server colabo -> {} mcp", exe.display()));
    Ok(())
}

fn mcp_unregister(claude: Option<Claude>, log: &mut dyn FnMut(String)) -> io::Result<()> {
    let Some(claude) = claude else {
        log("Claude Code CLI not found. Remove manually:\n  claude mcp remove --scope user colabo".into());
        return Ok(());
    };
    log(match claude.remove()? {
        Ok(()) => "removed MCP registration".into(),
        Err(_) => "MCP server not registered at user scope".into(),
    });
    Ok(())
}

/// `colabo install|uninstall ...`; returns the process exit code.
pub fn run(install: bool, args: &[String]) -> i32 {
    let opts = match parse(args) {
        Ok(o) => o,
        Err(e) => {
            eprintln!("{e}\n{USAGE}");
            return 1;
        }
    };
    if opts.help {
        println!("{USAGE}");
        return 0;
    }
    let log = &mut |line: String| println!("{line}");
    let result = (|| {
        let explicit = opts.claude_dir.clone();
        let dir = resolve_dir(opts.claude_dir, std::env::var_os("CLAUDE_CONFIG_DIR"), dirs::home_dir())
            .ok_or_else(|| io::Error::other("home directory not found"))?;
        if install { install_skills(&dir, log)? } else { uninstall_skills(&dir, log)? }
        if opts.mcp {
            let claude = find_claude().map(|bin| Claude { bin, config_dir: explicit });
            if install { mcp_register(claude, &std::env::current_exe()?, log)? } else { mcp_unregister(claude, log)? }
        }
        io::Result::Ok(())
    })();
    match result {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("colabo: {e}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("colabo-install-{tag}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn skill(dir: &Path, name: &str) -> PathBuf {
        dir.join("skills").join(name).join("SKILL.md")
    }

    fn install(dir: &Path) -> Vec<String> {
        let mut lines = Vec::new();
        install_skills(dir, &mut |l| lines.push(l)).unwrap();
        lines
    }

    fn uninstall(dir: &Path) -> Vec<String> {
        let mut lines = Vec::new();
        uninstall_skills(dir, &mut |l| lines.push(l)).unwrap();
        lines
    }

    #[test]
    fn fresh_install_writes_all_skills() {
        let d = temp_dir("fresh");
        assert_eq!(install(&d).len(), 3);
        assert!(skill(&d, "colabo-motion").exists());
        for (name, content) in SKILLS {
            assert_eq!(fs::read_to_string(skill(&d, name)).unwrap(), content);
            assert!(content.starts_with(&format!("---\nname: {name}\n")));
        }
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn reinstall_same_content_makes_no_backup() {
        let d = temp_dir("same");
        install(&d);
        let report = install(&d);
        assert!(report.iter().all(|l| l.starts_with("unchanged ")), "{report:?}");
        assert!(!skill(&d, "colabo-deck").with_extension("md.bak").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn reinstall_over_edited_file_backs_it_up() {
        let d = temp_dir("edited");
        install(&d);
        fs::write(skill(&d, "colabo-deck"), "my edits").unwrap();
        install(&d);
        let bak = skill(&d, "colabo-deck").with_extension("md.bak");
        assert_eq!(fs::read_to_string(bak).unwrap(), "my edits");
        assert_eq!(fs::read_to_string(skill(&d, "colabo-deck")).unwrap(), SKILLS[0].1);
        assert!(!skill(&d, "colabo-design").with_extension("md.bak").exists());
        assert!(!skill(&d, "colabo-motion").with_extension("md.bak").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn existing_backup_is_not_clobbered() {
        let d = temp_dir("bak");
        install(&d);
        let bak = skill(&d, "colabo-deck").with_extension("md.bak");
        fs::write(&bak, "first backup").unwrap();
        fs::write(skill(&d, "colabo-deck"), "second edits").unwrap();
        install(&d);
        assert_eq!(fs::read_to_string(&bak).unwrap(), "first backup");
        let bak1 = PathBuf::from(format!("{}.1", bak.display()));
        assert_eq!(fs::read_to_string(&bak1).unwrap(), "second edits");
        let report = uninstall(&d);
        assert!(report.contains(&format!("deleted backup {}", bak.display())), "{report:?}");
        assert!(report.contains(&format!("deleted backup {}", bak1.display())), "{report:?}");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn uninstall_removes_skill_dirs_only() {
        let d = temp_dir("uninstall");
        install(&d);
        fs::create_dir_all(d.join("skills/other")).unwrap();
        uninstall(&d);
        assert!(!d.join("skills/colabo-deck").exists());
        assert!(!d.join("skills/colabo-design").exists());
        assert!(!d.join("skills/colabo-motion").exists());
        assert!(d.join("skills/other").exists());
        assert!(uninstall(&d).iter().all(|l| l.starts_with("not installed ")));
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn parses_flags_and_rejects_unknown() {
        let args = |s: &[&str]| s.iter().map(|a| a.to_string()).collect::<Vec<_>>();
        assert_eq!(
            parse(&args(&["--claude-dir", "/x", "--no-mcp"])).unwrap(),
            Opts { claude_dir: Some("/x".into()), mcp: false, help: false }
        );
        assert!(parse(&args(&["--help"])).unwrap().help);
        assert!(parse(&args(&["--bogus"])).is_err());
        assert!(parse(&args(&["--claude-dir"])).is_err());
        assert!(parse(&args(&["--claude-dir", "--no-mcp"])).is_err());
    }

    #[test]
    fn resolves_claude_dir() {
        let home = Some(PathBuf::from("/home/u"));
        let env = Some(OsString::from("/cfg"));
        assert_eq!(resolve_dir(Some("/x".into()), env.clone(), home.clone()), Some("/x".into()));
        assert_eq!(resolve_dir(None, env, home.clone()), Some("/cfg".into()));
        assert_eq!(resolve_dir(None, Some(OsString::new()), home.clone()), Some("/home/u/.claude".into()));
        assert_eq!(resolve_dir(None, None, home), Some("/home/u/.claude".into()));
        assert_eq!(resolve_dir(None, None, None), None);
    }

    #[cfg(not(windows))]
    #[test]
    fn manual_hint_single_quotes_exe() {
        assert_eq!(quote(Path::new("/A B/it's/colabo")), r"'/A B/it'\''s/colabo'");
    }
}
