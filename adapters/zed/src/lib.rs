use std::fs;
use std::path::Path;
use zed_extension_api::{self as zed, LanguageServerId, Result};

const SERVER_VERSION: &str = "4.1.3";

struct OakAssistant {
    server_path: Option<String>,
}

impl OakAssistant {
    fn server_path(&mut self, language_server_id: &LanguageServerId) -> Result<String> {
        if let Some(path) = &self.server_path {
            if fs::metadata(path).is_ok_and(|metadata| metadata.is_file()) {
                return Ok(path.clone());
            }
        }

        let (os, arch) = zed::current_platform();
        let platform = match os {
            zed::Os::Windows => "win32",
            zed::Os::Mac => "darwin",
            zed::Os::Linux => "linux",
        };
        let architecture = match arch {
            zed::Architecture::X8664 => "x64",
            zed::Architecture::Aarch64 => "arm64",
            zed::Architecture::X86 => return Err("Oak language server does not support 32-bit x86".to_string()),
        };
        let directory = format!("oak-language-server-{SERVER_VERSION}-{platform}-{architecture}");
        let path = format!("{directory}/dist/src/adapters/zed/server.js");
        let suffix = if platform == "win32" { ".exe" } else { "" };
        let compiler = format!("{directory}/node_modules/@typescript/typescript-{platform}-{architecture}/lib/tsc{suffix}");
        if !Path::new(&path).is_file() || !Path::new(&compiler).is_file() {
            zed::set_language_server_installation_status(language_server_id, &zed::LanguageServerInstallationStatus::Downloading);
            let url = format!("https://github.com/pqcqaq/oak-assistant-new/releases/download/v{SERVER_VERSION}/{directory}.tar.gz");
            let result = zed::download_file(&url, &directory, zed::DownloadedFileType::GzipTar);
            zed::set_language_server_installation_status(language_server_id, &zed::LanguageServerInstallationStatus::None);
            result.map_err(|error| format!("Could not download {url}: {error}"))?;
        }
        for file in [&path, &compiler] {
            if !Path::new(file).is_file() {
                return Err(format!("Oak language server archive did not contain '{file}'"));
            }
        }
        if platform != "win32" {
            zed::make_file_executable(&compiler)?;
        }
        let absolute = std::env::current_dir().map_err(|error| error.to_string())?.join(path);
        let server = absolute.to_string_lossy().into_owned();
        self.server_path = Some(server.clone());
        Ok(server)
    }
}

impl zed::Extension for OakAssistant {
    fn new() -> Self {
        Self { server_path: None }
    }

    fn language_server_command(
        &mut self,
        language_server_id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<zed::Command> {
        let server = self.server_path(language_server_id)?;
        let node = match worktree.which("node") {
            Some(path) => path,
            None => zed::node_binary_path()?,
        };
        let args = if language_server_id.as_ref() == "oak-workspace-setup" {
            let setup = Path::new(&server).with_file_name("workspace-setup.js");
            vec![setup.to_string_lossy().into_owned(), worktree.root_path()]
        } else {
            vec![server, "--stdio".to_string()]
        };
        Ok(zed::Command {
            command: node,
            args,
            env: Default::default(),
        })
    }

    fn label_for_completion(
        &self,
        _language_server_id: &LanguageServerId,
        completion: zed::lsp::Completion,
    ) -> Option<zed::CodeLabel> {
        let label = completion.label;
        Some(zed::CodeLabel {
            filter_range: (0..label.len()).into(),
            spans: vec![zed::CodeLabelSpan::code_range(0..label.len())],
            code: label,
        })
    }
}

zed::register_extension!(OakAssistant);
