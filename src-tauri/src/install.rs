use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

const SKILLS: [(&str, &str); 4] = [
    ("colabo-deck", include_str!("../../skills/colabo-deck/SKILL.md")),
    ("colabo-design", include_str!("../../skills/colabo-design/SKILL.md")),
    ("colabo-motion", include_str!("../../skills/colabo-motion/SKILL.md")),
    ("colabo-figma", include_str!("../../skills/colabo-figma/SKILL.md")),
];

/// The design knowledge base each skill links to (kb/), copied beside its SKILL.md.
const KB: [(&str, &str); 17] = [
    ("colabo-design/kb/principles.md", include_str!("../../skills/colabo-design/kb/principles.md")),
    ("colabo-design/kb/layouts.md", include_str!("../../skills/colabo-design/kb/layouts.md")),
    ("colabo-design/kb/numbers.md", include_str!("../../skills/colabo-design/kb/numbers.md")),
    ("colabo-deck/kb/checklist.md", include_str!("../../skills/colabo-deck/kb/checklist.md")),
    ("colabo-deck/kb/recipes/plain.md", include_str!("../../skills/colabo-deck/kb/recipes/plain.md")),
    ("colabo-deck/kb/recipes/keynote.md", include_str!("../../skills/colabo-deck/kb/recipes/keynote.md")),
    ("colabo-deck/kb/recipes/launch.md", include_str!("../../skills/colabo-deck/kb/recipes/launch.md")),
    ("colabo-deck/kb/recipes/pitch.md", include_str!("../../skills/colabo-deck/kb/recipes/pitch.md")),
    ("colabo-deck/kb/recipes/editorial.md", include_str!("../../skills/colabo-deck/kb/recipes/editorial.md")),
    ("colabo-deck/kb/recipes/lesson.md", include_str!("../../skills/colabo-deck/kb/recipes/lesson.md")),
    ("colabo-deck/kb/recipes/report.md", include_str!("../../skills/colabo-deck/kb/recipes/report.md")),
    ("colabo-deck/kb/recipes/ir.md", include_str!("../../skills/colabo-deck/kb/recipes/ir.md")),
    ("colabo-deck/kb/recipes/review.md", include_str!("../../skills/colabo-deck/kb/recipes/review.md")),
    ("colabo-deck/kb/other-recipes.md", include_str!("../../skills/colabo-deck/kb/other-recipes.md")),
    ("colabo-deck/kb/editing.md", include_str!("../../skills/colabo-deck/kb/editing.md")),
    ("colabo-design/kb/other-styles.md", include_str!("../../skills/colabo-design/kb/other-styles.md")),
    ("colabo-deck/kb/ops.md", include_str!("../../skills/colabo-deck/kb/ops.md")),
];

const USAGE: &str = "Usage: colabo install|uninstall [--agent claude|codex] [--skills-dir <path>] [--claude-dir <path>] [--codex-home <path>] [--no-mcp]
  install    copy the Colabo skills and register the MCP server with the selected agent
  uninstall  delete the Colabo skill directories, including edits and backups, and remove the MCP registration
  --agent <name>       claude (default) or codex
  --skills-dir <path>  exact skill root (default Claude: <claude-dir>/skills; Codex: ~/.agents/skills)
  --claude-dir <path>  Claude config dir (default $CLAUDE_CONFIG_DIR, else ~/.claude); Claude only
  --codex-home <path>  Codex config dir, passed as CODEX_HOME; Codex only, does not change the skill root
  --no-mcp             skip registering/removing the MCP server";

#[derive(Clone, Copy, Debug, PartialEq)]
enum Agent {
    Claude,
    Codex,
}

impl Agent {
    fn name(self) -> &'static str {
        match self { Self::Claude => "claude", Self::Codex => "codex" }
    }

    fn config_env(self) -> &'static str {
        match self { Self::Claude => "CLAUDE_CONFIG_DIR", Self::Codex => "CODEX_HOME" }
    }

    fn remove_args(self) -> Vec<&'static OsStr> {
        match self {
            Self::Claude => vec!["mcp", "remove", "--scope", "user", "colabo"],
            Self::Codex => vec!["mcp", "remove", "colabo"],
        }.into_iter().map(OsStr::new).collect()
    }

    fn add_args(self) -> Vec<&'static OsStr> {
        match self {
            Self::Claude => vec!["mcp", "add", "--scope", "user", "colabo", "--"],
            Self::Codex => vec!["mcp", "add", "colabo", "--"],
        }.into_iter().map(OsStr::new).collect()
    }
}

#[derive(Debug, PartialEq)]
struct Opts {
    agent: Agent,
    claude_dir: Option<PathBuf>,
    skills_dir: Option<PathBuf>,
    codex_home: Option<PathBuf>,
    mcp: bool,
    help: bool,
}

fn parse(args: &[String]) -> Result<Opts, String> {
    let mut opts = Opts { agent: Agent::Claude, claude_dir: None, skills_dir: None, codex_home: None, mcp: true, help: false };
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--agent" => {
                opts.agent = match it.next().map(String::as_str) {
                    Some("claude") => Agent::Claude,
                    Some("codex") => Agent::Codex,
                    _ => return Err("--agent needs claude or codex".into()),
                };
            }
            "--claude-dir" | "--skills-dir" | "--codex-home" => {
                let path = match it.next() {
                    Some(p) if !p.is_empty() && !p.starts_with('-') => PathBuf::from(p),
                    _ => return Err(format!("{a} needs a path")),
                };
                match a.as_str() {
                    "--claude-dir" => opts.claude_dir = Some(path),
                    "--skills-dir" => opts.skills_dir = Some(path),
                    _ => opts.codex_home = Some(path),
                }
            }
            "--no-mcp" => opts.mcp = false,
            "-h" | "--help" => opts.help = true,
            other => return Err(format!("unknown option: {other}")),
        }
    }
    if opts.agent == Agent::Codex && opts.claude_dir.is_some() {
        return Err("--claude-dir requires --agent claude".into());
    }
    if opts.agent == Agent::Claude && opts.codex_home.is_some() {
        return Err("--codex-home requires --agent codex".into());
    }
    Ok(opts)
}

/// Explicit --claude-dir, else $CLAUDE_CONFIG_DIR, else ~/.claude.
fn resolve_dir(explicit: Option<PathBuf>, env: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    explicit
        .or_else(|| env.filter(|v| !v.is_empty()).map(PathBuf::from))
        .or_else(|| home.filter(|h| !h.as_os_str().is_empty()).map(|h| h.join(".claude")))
}

fn resolve_skills(opts: &Opts, claude_env: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    opts.skills_dir.clone().or_else(|| match opts.agent {
        Agent::Claude => resolve_dir(opts.claude_dir.clone(), claude_env, home).map(|dir| dir.join("skills")),
        Agent::Codex => home.filter(|h| !h.as_os_str().is_empty()).map(|dir| dir.join(".agents/skills")),
    })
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
    let files = SKILLS.iter().map(|(name, content)| (dir.join(name).join("SKILL.md"), *content)).chain(KB.iter().map(|(file, content)| (dir.join(file), *content)));
    for (path, content) in files {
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
        let path = dir.join(name);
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

fn find_agent(agent: Agent, path: Option<&OsStr>) -> Option<PathBuf> {
    let path = path.filter(|p| !p.is_empty())?;
    let name = agent.name();
    let names = if cfg!(windows) { vec![format!("{name}.exe"), format!("{name}.cmd")] } else { vec![name.to_string()] };
    std::env::split_paths(path)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|p| p.is_file())
}

struct AgentCli {
    agent: Agent,
    bin: PathBuf,
    config_dir: Option<PathBuf>,
}

impl AgentCli {
    fn run(&self, args: &[&OsStr]) -> io::Result<Result<(), String>> {
        let mut cmd = Command::new(&self.bin);
        cmd.args(args);
        if let Some(d) = &self.config_dir {
            cmd.env(self.agent.config_env(), d);
        }
        let out = cmd.output()?;
        Ok(if out.status.success() {
            Ok(())
        } else {
            Err(format!("{}: {}", out.status, String::from_utf8_lossy(&out.stderr).trim()))
        })
    }

    fn remove(&self) -> io::Result<Result<(), String>> {
        self.run(&self.agent.remove_args())
    }
}

fn quote(exe: &Path) -> String {
    let s = exe.to_string_lossy();
    if cfg!(windows) { format!("\"{s}\"") } else { format!("'{}'", s.replace('\'', r"'\''")) }
}

fn mcp_register(agent: Agent, cli: Option<AgentCli>, exe: &Path, log: &mut dyn FnMut(String)) -> io::Result<()> {
    let Some(cli) = cli else {
        let mut command: Vec<String> = agent.add_args().iter().map(|s| s.to_string_lossy().into_owned()).collect();
        command.extend([quote(exe), "mcp".into()]);
        log(format!(
            "{} CLI not found: skills installed; MCP registration skipped. Register manually:\n  {} {}",
            agent.name(), agent.name(), command.join(" ")
        ));
        return Ok(());
    };
    match cli.remove()? {
        Ok(()) => log("removed previous MCP registration".into()),
        Err(e) if agent == Agent::Codex => return Err(io::Error::other(format!("`codex mcp remove` failed: {e}"))),
        // shortcut: Claude absence may fail removal; preserve first installs until its CLI exposes a typed absent result.
        Err(e) => log(format!("previous MCP registration removal skipped: {e}")),
    }
    let mut args = agent.add_args();
    args.extend([exe.as_os_str(), OsStr::new("mcp")]);
    cli.run(&args)?.map_err(|e| io::Error::other(format!("`{} mcp add` failed: {e}", agent.name())))?;
    log(format!("registered MCP server colabo -> {} mcp", exe.display()));
    Ok(())
}

fn mcp_unregister(agent: Agent, cli: Option<AgentCli>, log: &mut dyn FnMut(String)) -> io::Result<()> {
    let Some(cli) = cli else {
        let args: Vec<String> = agent.remove_args().iter().map(|s| s.to_string_lossy().into_owned()).collect();
        log(format!("{} CLI not found: skills removed; MCP removal skipped. Remove manually:\n  {} {}", agent.name(), agent.name(), args.join(" ")));
        return Ok(());
    };
    cli.remove()?.map_err(|e| io::Error::other(format!("`{} mcp remove` failed: {e}", agent.name())))?;
    log("removed MCP registration".into());
    Ok(())
}

fn execute(install: bool, opts: &Opts, skills: &Path, cli: Option<AgentCli>, exe: &Path, log: &mut dyn FnMut(String)) -> io::Result<()> {
    if install { install_skills(skills, log)? } else { uninstall_skills(skills, log)? }
    if opts.mcp {
        if cli.is_none()
            && let Some(dir) = opts.claude_dir.as_ref().or(opts.codex_home.as_ref())
        {
            log(format!("For the manual command, set {} to {}", opts.agent.config_env(), quote(dir)));
        }
        if install { mcp_register(opts.agent, cli, exe, log)? } else { mcp_unregister(opts.agent, cli, log)? }
    }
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
        let dir = resolve_skills(&opts, std::env::var_os("CLAUDE_CONFIG_DIR"), dirs::home_dir())
            .ok_or_else(|| io::Error::other("home directory not found"))?;
        let cli = if opts.mcp {
            find_agent(opts.agent, std::env::var_os("PATH").as_deref()).map(|bin| AgentCli {
                agent: opts.agent,
                bin,
                config_dir: opts.claude_dir.clone().or(opts.codex_home.clone()),
            })
        } else { None };
        execute(install, &opts, &dir, cli, &std::env::current_exe()?, log)?;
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
        dir.join(name).join("SKILL.md")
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
        assert_eq!(install(&d).len(), SKILLS.len() + KB.len());
        assert!(skill(&d, "colabo-motion").exists());
        assert!(skill(&d, "colabo-figma").exists());
        for (name, content) in SKILLS {
            assert_eq!(fs::read_to_string(skill(&d, name)).unwrap(), content);
            assert!(content.starts_with(&format!("---\nname: {name}\n")));
        }
        for (file, content) in KB {
            assert_eq!(fs::read_to_string(d.join(file)).unwrap(), content);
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
        assert!(!skill(&d, "colabo-figma").with_extension("md.bak").exists());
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
        fs::create_dir_all(d.join("other")).unwrap();
        uninstall(&d);
        assert!(!d.join("colabo-deck").exists());
        assert!(!d.join("colabo-design").exists());
        assert!(!d.join("colabo-motion").exists());
        assert!(!d.join("colabo-figma").exists());
        assert!(d.join("other").exists());
        assert!(uninstall(&d).iter().all(|l| l.starts_with("not installed ")));
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn parses_flags_and_rejects_unknown() {
        let args = |s: &[&str]| s.iter().map(|a| a.to_string()).collect::<Vec<_>>();
        assert_eq!(
            parse(&args(&["--claude-dir", "/x", "--no-mcp"])).unwrap(),
            Opts { agent: Agent::Claude, claude_dir: Some("/x".into()), skills_dir: None, codex_home: None, mcp: false, help: false }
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

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn parses_agent_and_exact_skill_root() {
        assert_eq!(parse(&args(&[])).unwrap().agent, Agent::Claude);
        let opts = parse(&args(&["--agent", "codex", "--skills-dir", "/skills", "--codex-home", "/cfg"])).unwrap();
        assert_eq!(opts.agent, Agent::Codex);
        assert_eq!(opts.skills_dir, Some("/skills".into()));
        assert_eq!(opts.codex_home, Some("/cfg".into()));
        for values in [
            vec!["--agent", "other"], vec!["--agent"], vec!["--skills-dir"],
            vec!["--codex-home", "--no-mcp"], vec!["--agent", ""],
            vec!["--skills-dir", ""], vec!["--claude-dir", ""],
            vec!["--agent", "codex", "--codex-home", ""],
            vec!["--agent", "codex", "--claude-dir", "/x"],
            vec!["--codex-home", "/x"],
        ] {
            assert!(parse(&args(&values)).is_err(), "{values:?}");
        }
    }

    #[test]
    fn resolves_agent_skill_roots_without_using_codex_home() {
        let home = Some(PathBuf::from("/home/u"));
        let opts = parse(&args(&[])).unwrap();
        assert_eq!(resolve_skills(&opts, Some("/cfg".into()), home.clone()), Some("/cfg/skills".into()));
        assert_eq!(resolve_skills(&opts, Some(OsString::new()), home.clone()), Some("/home/u/.claude/skills".into()));
        let opts = parse(&args(&["--agent", "codex", "--codex-home", "/config"])).unwrap();
        assert_eq!(resolve_skills(&opts, Some("/ignored".into()), home), Some("/home/u/.agents/skills".into()));
        assert_eq!(resolve_skills(&opts, None, None), None);
        assert_eq!(resolve_skills(&opts, None, Some(PathBuf::new())), None);
        let claude = parse(&args(&[])).unwrap();
        assert_eq!(resolve_skills(&claude, None, Some(PathBuf::new())), None);
        let separate = parse(&args(&["--claude-dir", "/cfg", "--skills-dir", "/exact"])).unwrap();
        assert_eq!(resolve_skills(&separate, None, None), Some("/exact".into()));
        let opts = parse(&args(&["--agent", "codex", "--skills-dir", "/exact"])).unwrap();
        assert_eq!(resolve_skills(&opts, None, None), Some("/exact".into()));
    }

    #[test]
    fn missing_cli_explains_skills_installed_and_quotes_manual_command() {
        let mut lines = Vec::new();
        mcp_register(Agent::Codex, None, Path::new("/A B/it's/colabo"), &mut |l| lines.push(l)).unwrap();
        let hint = lines.join("\n");
        assert!(hint.contains("skills installed; MCP registration skipped"), "{hint}");
        assert!(hint.contains(&format!("codex mcp add colabo -- {} mcp", quote(Path::new("/A B/it's/colabo")))), "{hint}");
    }

    #[test]
    fn finds_agent_launchers_in_injected_path() {
        let dir = temp_dir("path");
        let name = if cfg!(windows) { "codex.cmd" } else { "codex" };
        fs::write(dir.join(name), "").unwrap();
        let path = std::env::join_paths([&dir]).unwrap();
        assert_eq!(find_agent(Agent::Codex, Some(&path)), Some(dir.join(name)));
        assert_eq!(find_agent(Agent::Claude, Some(&path)), None);
        assert_eq!(find_agent(Agent::Codex, Some(OsStr::new(""))), None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    fn stub(dir: &Path, agent: Agent, fail: Option<&str>) -> AgentCli {
        use std::os::unix::fs::PermissionsExt;
        let bin = dir.join("agent stub");
        fs::write(&bin, format!(r#"#!/bin/sh
printf '%s\n' "$@" >> "$(dirname "$0")/argv"
printf '%s\n' "$CODEX_HOME" "$CLAUDE_CONFIG_DIR" >> "$(dirname "$0")/env"
if [ "$2" = "{}" ]; then
  echo 'registration refused' >&2
  exit 7
fi
"#, fail.unwrap_or(""))).unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).unwrap();
        AgentCli { agent, bin, config_dir: Some(dir.join("config home's")) }
    }

    #[cfg(unix)]
    #[test]
    fn codex_registration_preserves_arguments_and_config_home() {
        let dir = temp_dir("codex");
        let exe = dir.join("A B/it's/colabo");
        mcp_register(Agent::Codex, Some(stub(&dir, Agent::Codex, None)), &exe, &mut |_| {}).unwrap();
        let argv = fs::read_to_string(dir.join("argv")).unwrap();
        assert_eq!(argv.lines().collect::<Vec<_>>(), vec!["mcp", "remove", "colabo", "mcp", "add", "colabo", "--", exe.to_str().unwrap(), "mcp"]);
        let env = fs::read_to_string(dir.join("env")).unwrap();
        assert_eq!(env.lines().next(), Some(dir.join("config home's").to_str().unwrap()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn claude_registration_keeps_existing_arguments() {
        let dir = temp_dir("claude");
        let exe = dir.join("colabo");
        mcp_register(Agent::Claude, Some(stub(&dir, Agent::Claude, None)), &exe, &mut |_| {}).unwrap();
        let argv = fs::read_to_string(dir.join("argv")).unwrap();
        assert_eq!(argv.lines().collect::<Vec<_>>(), vec!["mcp", "remove", "--scope", "user", "colabo", "mcp", "add", "--scope", "user", "colabo", "--", exe.to_str().unwrap(), "mcp"]);
        let env = fs::read_to_string(dir.join("env")).unwrap();
        assert_eq!(env.lines().nth(1), Some(dir.join("config home's").to_str().unwrap()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn executed_registration_failure_surfaces_stderr() {
        let dir = temp_dir("failure");
        let err = mcp_register(Agent::Codex, Some(stub(&dir, Agent::Codex, Some("add"))), &dir.join("colabo"), &mut |_| {}).unwrap_err();
        assert!(err.to_string().contains("registration refused"), "{err}");
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn no_mcp_never_invokes_cli_and_uses_exact_skill_root() {
        let dir = temp_dir("no-mcp");
        let opts = parse(&args(&["--agent", "codex", "--no-mcp"])).unwrap();
        execute(true, &opts, &dir, Some(stub(&dir, Agent::Codex, None)), &dir.join("colabo"), &mut |_| {}).unwrap();
        assert!(!dir.join("argv").exists());
        assert!(dir.join("colabo-deck/SKILL.md").exists());
        assert!(!dir.join("skills").exists());
        execute(false, &opts, &dir, Some(stub(&dir, Agent::Codex, None)), &dir.join("colabo"), &mut |_| {}).unwrap();
        assert!(!dir.join("colabo-deck").exists());
        assert!(!dir.join("argv").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn claude_pre_remove_failure_is_reported_and_registration_still_adds() {
        let dir = temp_dir("remove-failure");
        let cli = stub(&dir, Agent::Claude, Some("remove"));
        let mut log = Vec::new();
        mcp_register(Agent::Claude, Some(cli), &dir.join("colabo"), &mut |l| log.push(l)).unwrap();
        assert!(log.iter().any(|l| l.contains("registration refused")), "{log:?}");
        assert!(fs::read_to_string(dir.join("argv")).unwrap().contains("add"));
        let cli = AgentCli { agent: Agent::Codex, bin: dir.join("agent stub"), config_dir: None };
        let err = mcp_unregister(Agent::Codex, Some(cli), &mut |_| {}).unwrap_err();
        assert!(err.to_string().contains("registration refused"), "{err}");
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn codex_pre_remove_failure_surfaces_stderr_without_adding() {
        let dir = temp_dir("codex-remove-failure");
        let cli = stub(&dir, Agent::Codex, Some("remove"));
        let err = mcp_register(Agent::Codex, Some(cli), &dir.join("colabo"), &mut |_| {}).unwrap_err();
        assert!(err.to_string().contains("registration refused"), "{err}");
        assert!(!fs::read_to_string(dir.join("argv")).unwrap().contains("add"));
        fs::remove_dir_all(dir).unwrap();
    }
}
