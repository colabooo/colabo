use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const SKILLS: [(&str, &str); 2] = [
    ("colabo-deck", include_str!("../../skills/colabo-deck/SKILL.md")),
    ("colabo-design", include_str!("../../skills/colabo-design/SKILL.md")),
];

const USAGE: &str = "Usage: colabo install|uninstall [--claude-dir <path>] [--no-mcp]
  install    copy the Colabo skills into <claude-dir>/skills and register the MCP server with Claude Code
  uninstall  remove the Colabo skills and the MCP server registration
  --claude-dir <path>  Claude config dir (default ~/.claude)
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
            "--claude-dir" => opts.claude_dir = Some(it.next().ok_or("--claude-dir needs a path")?.into()),
            "--no-mcp" => opts.mcp = false,
            "-h" | "--help" => opts.help = true,
            other => return Err(format!("unknown option: {other}")),
        }
    }
    Ok(opts)
}

fn install_skills(dir: &Path) -> io::Result<Vec<String>> {
    let mut report = Vec::new();
    for (name, content) in SKILLS {
        let path = dir.join("skills").join(name).join("SKILL.md");
        match fs::read(&path) {
            Ok(old) if old == content.as_bytes() => {
                report.push(format!("unchanged {}", path.display()));
                continue;
            }
            Ok(_) => {
                let bak = path.with_extension("md.bak");
                fs::rename(&path, &bak)?;
                report.push(format!("backed up {}", bak.display()));
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => fs::create_dir_all(path.parent().unwrap())?,
            Err(e) => return Err(e),
        }
        fs::write(&path, content)?;
        report.push(format!("wrote {}", path.display()));
    }
    Ok(report)
}

fn uninstall_skills(dir: &Path) -> io::Result<Vec<String>> {
    let mut report = Vec::new();
    for (name, _) in SKILLS {
        let path = dir.join("skills").join(name);
        if path.exists() {
            fs::remove_dir_all(&path)?;
            report.push(format!("removed {}", path.display()));
        } else {
            report.push(format!("not installed {}", path.display()));
        }
    }
    Ok(report)
}

fn find_claude() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .flat_map(|dir| names.iter().map(move |n| dir.join(n)))
        .find(|p| p.is_file())
}

fn claude(bin: &Path, args: &[&str]) -> io::Result<bool> {
    Ok(std::process::Command::new(bin).args(args).output()?.status.success())
}

fn mcp_register(exe: &Path) -> io::Result<Vec<String>> {
    let exe = exe.to_string_lossy();
    let Some(bin) = find_claude() else {
        return Ok(vec![format!(
            "Claude Code CLI not found. Register manually:\n  claude mcp add --scope user colabo -- \"{exe}\" mcp"
        )]);
    };
    let mut report = Vec::new();
    if claude(&bin, &["mcp", "get", "colabo"])? {
        claude(&bin, &["mcp", "remove", "--scope", "user", "colabo"])?;
        report.push("removed previous MCP server registration".into());
    }
    if !claude(&bin, &["mcp", "add", "--scope", "user", "colabo", "--", &exe, "mcp"])? {
        return Err(io::Error::other("`claude mcp add` failed"));
    }
    report.push(format!("registered MCP server colabo -> {exe} mcp"));
    Ok(report)
}

fn mcp_unregister() -> io::Result<Vec<String>> {
    let Some(bin) = find_claude() else {
        return Ok(vec!["Claude Code CLI not found. Remove manually:\n  claude mcp remove --scope user colabo".into()]);
    };
    if !claude(&bin, &["mcp", "get", "colabo"])? {
        return Ok(vec!["MCP server colabo not registered".into()]);
    }
    if !claude(&bin, &["mcp", "remove", "--scope", "user", "colabo"])? {
        return Err(io::Error::other("`claude mcp remove` failed"));
    }
    Ok(vec!["removed MCP server colabo".into()])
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
    let result = (|| {
        let dir = match opts.claude_dir {
            Some(d) => d,
            None => dirs::home_dir().ok_or_else(|| io::Error::other("home directory not found"))?.join(".claude"),
        };
        let mut report = if install { install_skills(&dir)? } else { uninstall_skills(&dir)? };
        if opts.mcp {
            report.extend(if install { mcp_register(&std::env::current_exe()?)? } else { mcp_unregister()? });
        }
        io::Result::Ok(report)
    })();
    match result {
        Ok(report) => {
            for line in report {
                println!("{line}");
            }
            0
        }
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

    #[test]
    fn fresh_install_writes_both_skills() {
        let d = temp_dir("fresh");
        let report = install_skills(&d).unwrap();
        assert_eq!(report.len(), 2);
        for (name, content) in SKILLS {
            assert_eq!(fs::read_to_string(skill(&d, name)).unwrap(), content);
            assert!(content.starts_with(&format!("---\nname: {name}\n")));
        }
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn reinstall_same_content_makes_no_backup() {
        let d = temp_dir("same");
        install_skills(&d).unwrap();
        let report = install_skills(&d).unwrap();
        assert!(report.iter().all(|l| l.starts_with("unchanged ")), "{report:?}");
        assert!(!skill(&d, "colabo-deck").with_extension("md.bak").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn reinstall_over_edited_file_backs_it_up() {
        let d = temp_dir("edited");
        install_skills(&d).unwrap();
        fs::write(skill(&d, "colabo-deck"), "my edits").unwrap();
        install_skills(&d).unwrap();
        let bak = skill(&d, "colabo-deck").with_extension("md.bak");
        assert_eq!(fs::read_to_string(bak).unwrap(), "my edits");
        assert_eq!(fs::read_to_string(skill(&d, "colabo-deck")).unwrap(), SKILLS[0].1);
        assert!(!skill(&d, "colabo-design").with_extension("md.bak").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn uninstall_removes_skill_dirs_only() {
        let d = temp_dir("uninstall");
        install_skills(&d).unwrap();
        fs::create_dir_all(d.join("skills/other")).unwrap();
        uninstall_skills(&d).unwrap();
        assert!(!d.join("skills/colabo-deck").exists());
        assert!(!d.join("skills/colabo-design").exists());
        assert!(d.join("skills/other").exists());
        let again = uninstall_skills(&d).unwrap();
        assert!(again.iter().all(|l| l.starts_with("not installed ")));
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
    }
}
