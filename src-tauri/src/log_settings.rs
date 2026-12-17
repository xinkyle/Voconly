use crate::paths::logs_dir;
use crate::paths::models_dir;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU8, Ordering};

/// 从前端接收日志消息
#[tauri::command]
pub fn log_from_frontend(level: String, message: String) -> Result<(), String> {
    match level.as_str() {
        "trace" => log::trace!("{}", message),
        "debug" => log::debug!("{}", message),
        "info" => log::info!("{}", message),
        "warn" => log::warn!("{}", message),
        "error" => log::error!("{}", message),
        _ => log::info!("[{}] {}", level, message),
    }
    Ok(())
}

/// 日志级别枚举
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Trace = 1,
    Debug = 2,
    Info = 3,
    Warn = 4,
    Error = 5,
}

impl Default for LogLevel {
    fn default() -> Self {
        LogLevel::Warn
    }
}

impl LogLevel {
    /// 从字符串解析日志级别
    pub fn from_str(s: &str) -> Option<Self> {
        match s.to_lowercase().as_str() {
            "trace" => Some(LogLevel::Trace),
            "debug" => Some(LogLevel::Debug),
            "info" => Some(LogLevel::Info),
            "warn" => Some(LogLevel::Warn),
            "error" => Some(LogLevel::Error),
            _ => None,
        }
    }

    /// 转换为 log::LevelFilter
    pub fn to_level_filter(self) -> log::LevelFilter {
        match self {
            LogLevel::Trace => log::LevelFilter::Trace,
            LogLevel::Debug => log::LevelFilter::Debug,
            LogLevel::Info => log::LevelFilter::Info,
            LogLevel::Warn => log::LevelFilter::Warn,
            LogLevel::Error => log::LevelFilter::Error,
        }
    }
}

/// 从 u8 转换为 log::LevelFilter
pub fn level_filter_from_u8(level: u8) -> log::LevelFilter {
    match level {
        1 => log::LevelFilter::Trace,
        2 => log::LevelFilter::Debug,
        3 => log::LevelFilter::Info,
        4 => log::LevelFilter::Warn,
        5 => log::LevelFilter::Error,
        _ => log::LevelFilter::Debug,
    }
}

/// 全局原子变量存储文件日志级别
pub static FILE_LOG_LEVEL: AtomicU8 = AtomicU8::new(log::LevelFilter::Info as u8);

/// 获取当前日志目录路径
#[tauri::command]
pub fn get_log_dir_path() -> Result<String, String> {
    let log_dir = logs_dir()?;
    Ok(log_dir.to_string_lossy().to_string())
}

/// 在文件管理器中打开日志目录
#[tauri::command]
pub fn open_log_dir() -> Result<(), String> {
    let log_dir = logs_dir()?;

    // 在文件管理器中打开
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("Failed to open log directory: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("Failed to open log directory: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("Failed to open log directory: {}", e))?;
    }

    Ok(())
}

/// 获取模型目录路径
#[tauri::command]
pub fn get_models_dir_path() -> Result<String, String> {
    let models_dir_path = models_dir()?;
    Ok(models_dir_path.to_string_lossy().to_string())
}

/// 获取用户数据目录路径
#[tauri::command]
pub fn get_user_data_dir_path() -> Result<String, String> {
    let dir = crate::paths::user_data_dir()?;
    Ok(dir.to_string_lossy().to_string())
}

/// 在文件管理器中打开用户数据目录
#[tauri::command]
pub fn open_user_data_dir() -> Result<(), String> {
    let dir = crate::paths::user_data_dir()?;

    // 在文件管理器中打开
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open user data directory: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open user data directory: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open user data directory: {}", e))?;
    }

    Ok(())
}

/// 规范化用户选择的目录：去掉 Windows `\\?\` 前缀，避免界面上出现 `\\?\D:\abc`
fn normalize_user_path(p: &std::path::Path) -> std::path::PathBuf {
    crate::paths::strip_verbatim_prefix(p.to_path_buf())
}

/// 校验用户选择的目录，并推导真正的用户数据目录
/// - 用户选的是父目录（如 D:\abc），真正的数据目录是其中的 user-data 子目录
/// - 若用户直接选中了已以 user-data 结尾的目录，则直接用，避免出现 user-data\user-data
/// - 目录不存在时自动创建
/// - 不允许落在默认用户数据目录内部
fn resolve_target_dir(path: &str, leaf: &str) -> Result<std::path::PathBuf, String> {
    let raw = std::path::PathBuf::from(path);
    if !raw.is_absolute() {
        return Err("请选择一个有效的目录".to_string());
    }
    if !raw.exists() {
        std::fs::create_dir_all(&raw)
            .map_err(|e| format!("无法创建目录 {}: {}", raw.display(), e))?;
    }
    let canonical = raw
        .canonicalize()
        .map_err(|_| format!("目录无法访问: {}", raw.display()))?;
    let canonical = normalize_user_path(&canonical);

    let already_target = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| {
            n.eq_ignore_ascii_case(leaf)
                || (leaf == "user-data" && n.eq_ignore_ascii_case("user data"))
        })
        .unwrap_or(false);

    let data_dir = if already_target {
        canonical
    } else {
        canonical.join(leaf)
    };

    if !data_dir.exists() {
        std::fs::create_dir_all(&data_dir)
            .map_err(|e| format!("无法创建目录 {}: {}", data_dir.display(), e))?;
    }

    // 用户数据目录不允许落在默认目录内部（否则会互相包含，迁移时容易死锁/递归）
    if leaf == "user-data" {
        let default_dir = normalize_user_path(&crate::paths::default_user_data_dir()?);
        if data_dir == default_dir || data_dir.starts_with(&default_dir) {
            return Err("不能将用户数据目录设置在默认目录内部".to_string());
        }
    }

    Ok(normalize_user_path(&data_dir))
}

/// 兼容旧签名（用户数据目录）
fn resolve_target_data_dir(path: &str) -> Result<std::path::PathBuf, String> {
    resolve_target_dir(path, "user-data")
}

/// 迁移旧数据目录内容到新目录（尽力而为，单条失败只告警不中断）
fn migrate_user_data(old_dir: &std::path::Path, new_dir: &std::path::Path) {
    for name in [
        "logs",
        "models",
        "archive",
        "cache",
        "tmp",
        "crash_reports",
        "llm_models",
    ] {
        let src = old_dir.join(name);
        if src.is_dir() {
            let dst = new_dir.join(name);
            if !dst.exists() {
                if let Err(e) = copy_dir_recursive(&src, &dst) {
                    log::warn!("[set_user_data_dir] Failed to migrate {}: {}", name, e);
                }
            }
        }
    }

    if let Ok(read) = std::fs::read_dir(old_dir) {
        for entry in read.flatten() {
            let src = entry.path();
            if src.is_file() {
                let dst = new_dir.join(entry.file_name());
                if !dst.exists() {
                    if let Err(e) = std::fs::copy(&src, &dst) {
                        log::warn!(
                            "[set_user_data_dir] Failed to copy {}: {}",
                            entry.file_name().to_string_lossy(),
                            e
                        );
                    }
                }
            }
        }
    }
}

/// 往指定 config.json 写入 customUserDataDir 指针
fn write_dir_pointer(
    config_path: &std::path::Path,
    pointer: Option<&str>,
) -> Result<(), String> {
    let mut value: serde_json::Value = std::fs::read_to_string(config_path)
        .ok()
        .and_then(|c| serde_json::from_str(&c).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    value["customUserDataDir"] = match pointer {
        Some(p) => serde_json::json!(p),
        None => serde_json::Value::Null,
    };
    let text = serde_json::to_string_pretty(&value)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;
    std::fs::write(config_path, text).map_err(|e| format!("Failed to write config: {}", e))
}

/// 更改用户数据目录
/// - 用户选中的是父目录，真正的数据放在其 `user-data` 子目录
/// - 立即迁移现有数据（logs、models、配置、历史等）
/// - restart_now=true：写入指针并立刻重启；false：只写 pendingUserDataDir，下次启动生效
#[tauri::command]
pub fn set_user_data_dir(
    path: String,
    restart_now: bool,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let new_dir = resolve_target_data_dir(&path)?;
    let old_dir = crate::paths::user_data_dir()?;
    let old_norm = normalize_user_path(&old_dir);

    if old_norm == new_dir {
        return Err("选择的目录就是当前的用户数据目录".to_string());
    }

    migrate_user_data(&old_dir, &new_dir);

    // 新目录里的配置也带上指针，重启后读到的路径与引导一致
    let pointer = new_dir.to_string_lossy().to_string();
    write_dir_pointer(&new_dir.join("config.json"), Some(&pointer))?;

    // 默认目录下的引导配置决定重启后去哪（读取逻辑见 paths::bootstrap_config_file_path）
    let bootstrap = crate::paths::bootstrap_config_file_path()?;
    let mut boot: serde_json::Value = std::fs::read_to_string(&bootstrap)
        .ok()
        .and_then(|c| serde_json::from_str(&c).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if restart_now {
        boot["customUserDataDir"] = serde_json::json!(pointer);
        boot["pendingUserDataDir"] = serde_json::Value::Null;
    } else {
        // 延后生效：当前会话仍用旧目录，重启时才切过去
        boot["pendingUserDataDir"] = serde_json::json!(pointer);
    }
    let text = serde_json::to_string_pretty(&boot)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;
    std::fs::write(&bootstrap, text).map_err(|e| format!("Failed to write config: {}", e))?;

    log::info!(
        "[set_user_data_dir] {} -> {} (restart_now={})",
        old_norm.display(),
        new_dir.display(),
        restart_now
    );

    if restart_now {
        app.restart();
    }
    Ok(())
}

/// 复制缺失的文件/目录（不覆盖已存在内容）
fn copy_missing_entries(src: &std::path::Path, dst: &std::path::Path) {
    let Ok(read) = std::fs::read_dir(src) else {
        return;
    };
    for entry in read.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if to.exists() {
            continue;
        }
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        let result = if is_dir {
            copy_dir_recursive(&from, &to)
        } else {
            std::fs::copy(&from, &to)
                .map(|_| ())
                .map_err(|e| e.to_string())
        };
        if let Err(e) = result {
            log::warn!(
                "[copy_missing_entries] {} 复制失败: {}",
                from.display(),
                e
            );
        }
    }
}

/// 更改模型目录
/// - 用户选中的是父目录，真正的模型目录是其 `models` 子目录
/// - 现有模型文件立即复制过去
/// - restart_now=true：写入指针并立刻重启；false：写 pendingModelsDir，下次启动生效
#[tauri::command]
pub fn set_models_dir(
    path: String,
    restart_now: bool,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let new_dir = resolve_target_dir(&path, "models")?;
    let old_dir = normalize_user_path(&crate::paths::models_dir()?);

    if old_dir == new_dir {
        return Err("选择的目录就是当前的模型目录".to_string());
    }

    copy_missing_entries(&old_dir, &new_dir);
    let pointer = new_dir.to_string_lossy().to_string();

    // 模型目录指针存在当前用户数据目录的 config.json 里
    let config_path = crate::paths::config_file_path()?;
    let mut value: serde_json::Value = std::fs::read_to_string(&config_path)
        .ok()
        .and_then(|c| serde_json::from_str(&c).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if restart_now {
        value["customModelsDir"] = serde_json::json!(pointer);
        value["pendingModelsDir"] = serde_json::Value::Null;
    } else {
        value["pendingModelsDir"] = serde_json::json!(pointer);
    }
    let text = serde_json::to_string_pretty(&value)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;
    std::fs::write(&config_path, text).map_err(|e| format!("Failed to write config: {}", e))?;

    log::info!(
        "[set_models_dir] {} -> {} (restart_now={})",
        old_dir.display(),
        new_dir.display(),
        restart_now
    );

    if restart_now {
        app.restart();
    }
    Ok(())
}

/// 重置用户数据目录为默认位置
#[tauri::command]
pub fn reset_user_data_dir(app: tauri::AppHandle) -> Result<(), String> {
    let config_path = crate::config::get_config_path()?;
    if config_path.exists() {
        let content = std::fs::read_to_string(&config_path)
            .map_err(|e| format!("Failed to read config: {}", e))?;
        let mut config: serde_json::Value =
            serde_json::from_str(&content).unwrap_or(serde_json::json!({}));
        config["customUserDataDir"] = serde_json::Value::Null;
        let updated = serde_json::to_string_pretty(&config)
            .map_err(|e| format!("Failed to serialize config: {}", e))?;
        std::fs::write(&config_path, updated)
            .map_err(|e| format!("Failed to write config: {}", e))?;
    }
    // 同时清掉默认目录引导配置里的指针，否则重启后仍会跳回自定义目录
    if let Ok(bootstrap) = crate::paths::bootstrap_config_file_path() {
        if let Ok(content) = std::fs::read_to_string(&bootstrap) {
            let mut boot: serde_json::Value =
                serde_json::from_str(&content).unwrap_or_else(|_| serde_json::json!({}));
            boot["customUserDataDir"] = serde_json::Value::Null;
            if let Ok(text) = serde_json::to_string_pretty(&boot) {
                if let Err(e) = std::fs::write(&bootstrap, text) {
                    log::warn!("[reset_user_data_dir] Failed to write bootstrap config: {}", e);
                }
            }
        }
    }
    log::info!("[reset_user_data_dir] User data dir reset to default");
    app.restart();
    Ok(())
}

/// 递归复制目录内容
fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) -> Result<(), String> {
    for entry in std::fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let file_type = entry.file_type().map_err(|e| e.to_string())?;
        let target = dst.join(entry.file_name());
        if file_type.is_dir() {
            std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// 在文件管理器中打开模型目录
#[tauri::command]
pub fn open_models_dir() -> Result<(), String> {
    let models_dir_path = models_dir()?;

    // 在文件管理器中打开
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&models_dir_path)
            .spawn()
            .map_err(|e| format!("Failed to open models directory: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&models_dir_path)
            .spawn()
            .map_err(|e| format!("Failed to open models directory: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&models_dir_path)
            .spawn()
            .map_err(|e| format!("Failed to open models directory: {}", e))?;
    }

    Ok(())
}

/// 获取当前日志级别
#[tauri::command]
pub fn get_log_level() -> String {
    let level = FILE_LOG_LEVEL.load(Ordering::Relaxed);
    match level {
        1 => "trace".to_string(),
        2 => "debug".to_string(),
        3 => "info".to_string(),
        4 => "warn".to_string(),
        5 => "error".to_string(),
        _ => "debug".to_string(),
    }
}

/// 设置日志级别
#[tauri::command]
pub fn set_log_level(level: String) -> Result<(), String> {
    let log_level =
        LogLevel::from_str(&level).ok_or_else(|| format!("Invalid log level: {}", level))?;

    // 更新全局原子变量（立即生效）
    FILE_LOG_LEVEL.store(log_level.to_level_filter() as u8, Ordering::Relaxed);

    log::info!("[set_log_level] Log level changed to: {:?}", log_level);

    // 持久化到配置文件
    let config_path = crate::config::get_config_path()?;
    if config_path.exists() {
        let content = std::fs::read_to_string(&config_path)
            .map_err(|e| format!("Failed to read config: {}", e))?;
        let mut config: serde_json::Value =
            serde_json::from_str(&content).unwrap_or(serde_json::json!({}));

        config["log_level"] = serde_json::json!(level);
        let updated = serde_json::to_string_pretty(&config)
            .map_err(|e| format!("Failed to serialize config: {}", e))?;
        std::fs::write(&config_path, updated)
            .map_err(|e| format!("Failed to write config: {}", e))?;
    }

    Ok(())
}
