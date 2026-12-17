// src-tauri/src/paths.rs
//! 统一路径管理模块
//! 所有文件路径通过此模块管理，一处修改产品名即可全局切换

use std::path::PathBuf;

/// 应用根目录名称 - 统一入口
pub const APP_ROOT_NAME: &str = "Voconly";

/// Application 子目录名称 - 存放安装包分发的文件
pub const APPLICATION_DIR_NAME: &str = "Application";

/// User Data 子目录名称 - 存放用户运行时数据
pub const USER_DATA_DIR_NAME: &str = "User Data";

/// 获取应用根目录 (%LOCALAPPDATA%\Voconly)
pub fn app_root() -> Result<PathBuf, String> {
    dirs::data_local_dir()
        .ok_or_else(|| "无法获取 Local 数据目录".to_string())
        .map(|p| p.join(APP_ROOT_NAME))
}

/// 获取 Application 目录 (%LOCALAPPDATA%\Voconly\Application)
/// 存放安装包分发的文件：exe、python、resources、WebView
pub fn application_dir() -> Result<PathBuf, String> {
    app_root().map(|p| p.join(APPLICATION_DIR_NAME))
}

/// 获取默认 User Data 目录 (%LOCALAPPDATA%\Voconly\User Data)
pub fn default_user_data_dir() -> Result<PathBuf, String> {
    let path = app_root()?.join(USER_DATA_DIR_NAME);
    ensure_dir(&path)?;
    Ok(path)
}

/// 环境变量覆盖：开发/测试时可指定用户数据目录
/// 返回 None 表示未设置或无效
fn env_user_data_dir() -> Option<PathBuf> {
    std::env::var("VOCONLY_USER_DATA_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| PathBuf::from(s.trim()))
        .filter(|p| p.is_absolute())
}

/// 获取实际 User Data 目录
/// 优先级：环境变量 VOCONLY_USER_DATA_DIR > 配置文件 custom_user_data_dir > 默认目录
/// 配置文件解析逻辑见 config.rs::resolve_user_data_dir
pub fn user_data_dir() -> Result<PathBuf, String> {
    if let Some(p) = env_user_data_dir() {
        if p.is_dir() {
            return Ok(p);
        }
    }
    if let Some(p) = crate::config::resolve_config_user_data_dir() {
        if p.is_dir() {
            return Ok(p);
        }
    }
    default_user_data_dir()
}

/// 获取内置资源目录 (%LOCALAPPDATA%\Voconly\Application)
/// 用于存放打包内置资源：dll 等文件
pub fn bundle_resource_dir() -> Result<PathBuf, String> {
    application_dir()
}

/// 获取内置资源文件路径（带多路径搜索）
/// 搜索顺序：
/// 1. 开发模式：项目源目录 src-tauri/resources/...
/// 2. macOS bundle: .app/Contents/Resources/resources/...
/// 3. 安装模式：Application/resources/...
/// 4. Portable：exe 同级目录
/// 例如: "resources/models/silero_vad.onnx"
pub fn resolve_resource_path(relative_path: &str) -> Result<PathBuf, String> {
    use std::env;

    // Build candidate paths
    let mut candidates: Vec<PathBuf> = Vec::new();

    // 1. Development: relative to cwd (src-tauri/)
    candidates.push(PathBuf::from(relative_path));

    // 2. macOS bundle: .app/Contents/Resources/resources/...
    #[cfg(target_os = "macos")]
    {
        if let Ok(exe) = env::current_exe() {
            // exe is at Contents/MacOS/Voconly
            // Resources are at Contents/Resources/
            if let Some(contents_dir) = exe.parent().and_then(|p| p.parent()) {
                candidates.push(contents_dir.join("Resources").join(relative_path));
            }
        }
    }

    // 3. Installed: Application directory
    if let Ok(app_dir) = application_dir() {
        candidates.push(app_dir.join(relative_path));
    }

    // 4. Portable: next to executable
    if let Ok(exe) = env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            candidates.push(exe_dir.join(relative_path));
        }
    }

    for candidate in &candidates {
        if candidate.exists() {
            return Ok(candidate.clone());
        }
    }

    // Default fallback: try Application directory
    application_dir()
        .map(|d| d.join(relative_path))
        .map_err(|_| format!("Resource not found: {}", relative_path))
}

/// 确保目录存在
pub fn ensure_dir(path: &PathBuf) -> Result<(), String> {
    if !path.exists() {
        std::fs::create_dir_all(path).map_err(|e| format!("创建目录失败: {}", e))?;
    }
    Ok(())
}

/// 去掉 Windows 扩展长度路径前缀（`\\?\`、`\\?\UNC\`）
///
/// `canonicalize()` 在 Windows 上返回的是 `\\?\D:\abc` 这种 verbatim 形式，
/// 直接展示给用户很难看，写进配置也会和用户选的路径对不上。
pub fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{}", rest));
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return PathBuf::from(rest.to_string());
    }
    path
}

/// 模型目录覆盖（启动时由配置 customModelsDir 决定；None 表示走默认规则）
static MODELS_DIR_OVERRIDE: std::sync::Mutex<Option<PathBuf>> = std::sync::Mutex::new(None);
/// 旧版模型目录迁移只尝试一次
static MODELS_LEGACY_MIGRATED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

/// 设置模型目录覆盖（启动时调用一次；需要重启才能改变）
pub fn set_models_dir_override(dir: Option<PathBuf>) {
    if let Ok(mut guard) = MODELS_DIR_OVERRIDE.lock() {
        *guard = dir.map(|d| strip_verbatim_prefix(d));
    }
}

/// 程序所在目录（便携版就是 exe 同级目录）
fn exe_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("无法获取程序路径: {}", e))?;
    exe.parent()
        .map(|p| p.to_path_buf())
        .ok_or_else(|| "无法获取程序所在目录".to_string())
}

fn dir_has_entries(dir: &PathBuf) -> bool {
    std::fs::read_dir(dir)
        .map(|mut it| it.next().is_some())
        .unwrap_or(false)
}

/// 默认模型目录的上级目录
/// - Windows/Linux 便携版：程序所在目录（即安装目录）
/// - macOS：.app 包内不可写，退回用户数据目录
fn default_models_base() -> Result<PathBuf, String> {
    #[cfg(target_os = "macos")]
    {
        user_data_dir()
    }
    #[cfg(not(target_os = "macos"))]
    {
        exe_dir()
    }
}

/// 默认模型目录：exe 同级 `models`（便携版即安装目录）
///
/// 兼容升级：首次运行时如果 exe 同级还没有模型，而旧版把模型放在
/// `User Data\models`，就尽量把文件搬过来（同盘 rename 瞬时完成，跨盘则复制），
/// 避免升级后界面里“模型全没了”。
pub fn default_models_dir() -> Result<PathBuf, String> {
    let exe_models = default_models_base()?.join("models");

    if !dir_has_entries(&exe_models)
        && !MODELS_LEGACY_MIGRATED.swap(true, std::sync::atomic::Ordering::SeqCst)
    {
        if let Ok(legacy) = user_data_dir().map(|d| d.join("models")) {
            if legacy.is_dir() && dir_has_entries(&legacy) && legacy != exe_models {
                let start = std::time::Instant::now();
                if let Err(e) = std::fs::create_dir_all(&exe_models) {
                    log::warn!("[ModelsDir] 无法创建 {}: {}", exe_models.display(), e);
                    return Ok(legacy);
                }
                let mut failed = false;
                if let Ok(read) = std::fs::read_dir(&legacy) {
                    for entry in read.flatten() {
                        let src = entry.path();
                        let dst = exe_models.join(entry.file_name());
                        if dst.exists() {
                            continue;
                        }
                        if std::fs::rename(&src, &dst).is_err() {
                            // 跨盘时 rename 会失败，退回复制
                            if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                                if copy_dir_all(&src, &dst).is_err() {
                                    failed = true;
                                }
                            } else if std::fs::copy(&src, &dst).is_err() {
                                failed = true;
                            }
                        }
                    }
                }
                log::info!(
                    "[ModelsDir] 旧模型目录迁移到 exe 同级完成: {} -> {} (失败={}, 耗时 {}ms)",
                    legacy.display(),
                    exe_models.display(),
                    failed,
                    start.elapsed().as_millis()
                );
                if failed {
                    log::warn!("[ModelsDir] 部分模型文件迁移失败，旧目录仍保留，可手动复制");
                }
            }
        }
    }

    Ok(exe_models)
}

fn copy_dir_all(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let target = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_all(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// 获取模型存储目录
/// 优先级：配置中的 customModelsDir > 默认（exe 同级 models）
pub fn models_dir() -> Result<PathBuf, String> {
    let override_dir = MODELS_DIR_OVERRIDE
        .lock()
        .ok()
        .and_then(|guard| guard.clone());

    let path = match override_dir {
        Some(dir) => dir,
        None => default_models_dir()?,
    };
    ensure_dir(&path)?;
    Ok(path)
}

/// 获取配置目录 (User Data)
pub fn config_dir() -> Result<PathBuf, String> {
    user_data_dir()
}

/// 获取配置文件路径 (User Data\config.json)
pub fn config_file_path() -> Result<PathBuf, String> {
    Ok(user_data_dir()?.join("config.json"))
}

/// 获取引导配置文件路径 (默认 User Data\config.json)
///
/// ⚠️ 这个路径**不走** user_data_dir() 解析，始终指向默认目录下的 config.json。
/// 自定义用户数据目录的指针就存在这里，user_data_dir() 靠它定位真实目录；
/// 如果这里也用 user_data_dir()，就会形成
/// user_data_dir -> resolve_config_user_data_dir -> config_file_path -> user_data_dir 的
/// 无限递归（实测直接栈溢出崩溃）。
pub fn bootstrap_config_file_path() -> Result<PathBuf, String> {
    Ok(default_user_data_dir()?.join("config.json"))
}

/// 获取历史记录文件路径 (User Data\history.json)
pub fn history_file_path() -> Result<PathBuf, String> {
    Ok(user_data_dir()?.join("history.json"))
}

/// 获取归档目录 (User Data\archive)
pub fn archive_dir() -> Result<PathBuf, String> {
    let path = user_data_dir()?.join("archive");
    ensure_dir(&path)?;
    Ok(path)
}

/// 获取临时文件目录 (User Data\tmp)
pub fn tmp_dir() -> Result<PathBuf, String> {
    let path = user_data_dir()?.join("tmp");
    ensure_dir(&path)?;
    Ok(path)
}

/// 获取日志目录 (User Data\logs)
pub fn logs_dir() -> Result<PathBuf, String> {
    let path = user_data_dir()?.join("logs");
    ensure_dir(&path)?;
    Ok(path)
}

/// 获取 LLM 模型存储目录 (User Data\llm_models)
pub fn llm_models_dir() -> Result<PathBuf, String> {
    let path = user_data_dir()?.join("llm_models");
    ensure_dir(&path)?;
    Ok(path)
}

/// 获取崩溃报告目录 (User Data\crash_reports)
pub fn crash_reports_dir() -> Result<PathBuf, String> {
    let path = user_data_dir()?.join("crash_reports");
    ensure_dir(&path)?;
    Ok(path)
}

/// 获取统计数据文件路径 (User Data\stats.json)
pub fn stats_file_path() -> Result<PathBuf, String> {
    Ok(user_data_dir()?.join("stats.json"))
}

/// 获取历史记录数据库路径 (User Data\history.db)
pub fn history_db_path() -> Result<PathBuf, String> {
    Ok(user_data_dir()?.join("history.db"))
}

/// 获取最后一次录音文件路径 (User Data/last_recording.wav)
/// 用于保存最近一次录音的完整音频，便于出问题时重新转录排查
pub fn last_recording_path() -> Result<PathBuf, String> {
    Ok(user_data_dir()?.join("last_recording.wav"))
}

/// 获取缓存目录 (User Data\cache)
pub fn cache_dir() -> Result<PathBuf, String> {
    let path = user_data_dir()?.join("cache");
    ensure_dir(&path)?;
    Ok(path)
}

/// 将相对路径转换为完整路径（带安全验证）
/// 验证路径不会逃逸出用户数据目录
/// 例如: "models/qwen3-asr-0.6-q4.gguf" → "Voconly\User Data\models\qwen3-asr-0.6-q4.gguf"
pub fn resolve_path(relative_path: &str) -> Result<PathBuf, String> {
    let root = user_data_dir()?;

    // 安全检查：不允许绝对路径和路径遍历
    if relative_path.starts_with('/') || relative_path.starts_with('\\') {
        return Err("不允许使用绝对路径".to_string());
    }

    // 正确的 Windows 驱动器路径检查（如 C:\、D:\）
    if relative_path.len() >= 2 && relative_path.chars().nth(1) == Some(':') {
        return Err("不允许使用绝对路径".to_string());
    }

    // 检查路径遍历攻击
    if relative_path.contains("..") {
        return Err("路径不允许包含父目录引用".to_string());
    }

    // 构建完整路径
    let full_path = root.join(relative_path);

    Ok(full_path)
}
