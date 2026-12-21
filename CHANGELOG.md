# Changelog
## [0.5.34] - 2026-12-21

### 问题修复
1. **修复重复点击语音模型卡片导致下载文件损坏的问题**（#25）。重复点击会保留当前下载进度，避免多个任务写入同一个临时文件。取消后可以重新下载，服务器提供文件长度时会在保存前进行核对。

---

### Bug Fixes
1. **Fixed model downloads being corrupted when a voice model card is clicked repeatedly** (#25). Repeated clicks preserve the current progress and prevent multiple tasks from writing to the same temporary file. Downloads can be restarted after cancellation, and completed files are checked against the expected response length when available.

===

## [0.5.33] - 2026-12-13

### 改进优化
1. **优化长按录音交互体验**，按下快捷键时立即开始录音，松开时再判断是长按（Push-to-Talk）还是短按（点击模式），消除 300ms 延迟感。

### 问题修复
2. **修复 Custom Provider 无法切换模型的问题**，已配置的自定义 API 端点再次打开设置时可以正确获取模型列表并切换模型。

---

### Improvements
1. **Optimized long-press recording interaction** - Recording starts immediately when pressing the shortcut key, with the mode (Push-to-Talk vs click mode) determined on release, eliminating the 300ms delay.

### Bug Fixes
2. **Fixed Custom Provider unable to switch models** - Configured custom API endpoints can now correctly fetch model list and switch models when reopening settings.

===

## [0.5.32] - 2026-12-10

### 新功能
1. **长按录音模式（Push-to-Talk）**，长按快捷键超过 300ms 自动开始录音，松开后自动停止并输出，实现按住说话的语音输入体验。

---

### New Features
1. **Push-to-Talk mode** - Long press the shortcut key for more than 300ms to start recording, release to automatically stop and output, enabling a hold-to-speak voice input experience.

===

## [0.5.31] - 2026-11-26

### 问题修复
1. **修复 Windows 记事本等 Edit 控件间歇性无法自动插入文字的问题**，改用原生 Edit 消息直接插入文字，完全绕过剪贴板，彻底解决剪贴板时序竞争导致的粘贴失败。

2. **修复剪贴板粘贴时序问题**，非标准 Edit 控件场景下增加剪贴板稳定检测、修饰键等待和静默时间保障，避免按键发送过快导致粘贴失败。

3. **改进交付状态反馈**，区分已确认、已提交、未提交、不确定四种状态，用户可明确知道文字是否成功插入，而非误导性的成功提示。

---

### Bug Fixes
1. **Fixed intermittent text insertion failure in Windows Notepad and other Edit controls** - Switched to native Edit messages for direct insertion, completely bypassing the clipboard and eliminating clipboard timing race conditions that caused paste failures.

2. **Fixed clipboard paste timing issue** - For non-standard Edit controls, added clipboard stability detection, modifier key waiting, and quiet time guarantees to prevent paste failures caused by keystrokes being sent too quickly.

3. **Improved delivery status feedback** - Distinguished between Confirmed, Submitted, Not Submitted, and Uncertain states, allowing users to know clearly whether text was successfully inserted instead of misleading success messages.

===

## [0.5.30] - 2026-11-24

### 新功能
1. **历史记录搜索功能**，支持在历史记录中快速搜索已保存的转录内容。
2. **自定义 Provider Base URL 设置**，在 Customer Provider 中开放 Base URL 配置，用户可自行选择服务端点。

### 问题修复
3. 修复药丸窗口位置问题，让药丸跟随主窗口所在显示器显示，避免多显示器场景下的位置混乱。

---

### New Features
1. **History search feature** - Support quick search of saved transcription content in history records.
2. **Custom Provider Base URL setting** - Added Base URL configuration in Customer Provider, allowing users to customize service endpoints.

### Bug Fixes
3. Fixed pill window position issue - The pill now follows the monitor where the main window is located, avoiding position confusion in multi-monitor scenarios.

===

## [0.5.29] - 2026-11-10

### 新功能
1. **文件转录AI处理功能**，支持对转录后的文本进行AI改写和优化处理，可选择不同的AI模型和提示词预设。
2. **文件转录导出功能**，支持将转录结果导出为TXT和Word格式，方便用户保存和分享。
3. 文件转录界面增加重新处理按钮，支持对已转录的内容重新使用AI处理。

### 体验优化
4. 优化文件转录相关界面展示和交互体验。

---

### New Features
1. **File transcription AI processing feature**, supporting AI rewriting and optimization of transcribed text with different AI models and prompt presets.
2. **File transcription export feature**, supporting export of transcription results to TXT and Word formats for easy saving and sharing.
3. Added reprocess button in file transcription interface, supporting re-processing of transcribed content with AI.

### Improvements
4. Optimized file transcription interface display and interaction experience.

===

## [0.5.28] - 2026-11-09

### 新功能
1. 历史记录增加单条删除按钮，支持删除单条记录并弹出确认对话框。
2. 文件转录历史记录增加删除功能，支持单条删除和清空所有记录。

---

### New Features
1. Added delete button for individual history records with confirmation dialog.
2. Added delete functionality for file transcription history with single record deletion and clear all option.

===

## [0.5.27] - 2026-11-06

### 问题修复
1. 修复 Ollama 新版本不支持 keep_alive 参数值为负数的问题，将永久保持改为 87600h 约10年，并自动迁移旧配置。

### 体验优化
2. 浮动面板拖拽区域添加悬停提示，方便用户了解拖拽功能。
3. 转录状态下自动隐藏拖拽图标，避免用户在不可拖拽时产生困惑。
4. 重新设计药丸显示风格，视觉效果更具美感。

---

### Bug Fixes
1. Fixed Ollama new version not supporting keep_alive negative value, changed keep forever to 87600h about 10 years, and automatically migrates old configurations.

### Improvements
2. Added hover tooltip on float panel drag handle, helping users understand the drag feature.
3. Automatically hide drag icon during transcription state, avoiding confusion when dragging is disabled.
4. Redesigned pill display style for a more aesthetically pleasing look.

===

## [0.5.26] - 2026-11-05

### 新功能
1. **药丸归位功能**，将药丸窗口的拖拽图标改为归位图标，点击后可将药丸窗口重置到屏幕底部居中位置，方便用户快速找回被拖到屏幕外的药丸。

---

### New Features
1. **Panel reset feature** - Changed the drag handle icon to a reset icon, clicking it resets the pill panel to the bottom center of the screen, making it easy for users to quickly find the pill when it's dragged off-screen.

===

## [0.5.25] - 2026-11-05

### 问题修复
1. 修复快捷键组合键设置的问题。

---

### Bug Fixes
1. Fixed the issue with keyboard shortcut combination settings.

===

## [0.5.24] - 2026-10-27

### 新功能
1. 新增优化提示词预设场景，支持将语音转录的口语化文本优化为高质量提示词，包含深度拆解真实意图和补全用户视角两个核心能力。

2. 系统设置增加模型目录显示和打开按钮，方便用户直接访问模型存储位置，删除模型后需重启应用才能生效。

### 体验优化
3. 场景提示词设置页现在显示五个预设选项，包括新增的优化提示词场景。

4. 添加或编辑场景时的提示词类型下拉列表现在包含优化提示词选项。

5. 提示词修改后自动保存，无需手动点击保存按钮，提升操作流畅度。

6. 简化场景配置流程，移除场景配置中的自定义提示词输入框，自定义预设从分组显示改为平铺显示，提示词统一在场景提示词管理页面管理。

### 问题修复
7. 修复保存场景后自定义预设丢失的问题，确保预设数据同步更新。

---

### New Features
1. Added Optimize Prompt preset scene, supporting optimization of colloquial text from speech transcription into high-quality prompts, with two core capabilities: deeply deconstructing real intent and completing perspectives users are unaware of.

2. Added models directory display and open button in system settings, allowing users to directly access the model storage location. Note: Application restart required after deleting models for changes to take effect.

### Improvements
3. Scene prompt settings page now displays five preset options, including the new optimize prompt scene.

4. Prompt type dropdown in add/edit scene now includes the optimize prompt option.

5. Prompts are now auto-saved after modification, eliminating the need to manually click save button, improving operation smoothness.

6. Simplified scene configuration process by removing the custom prompt input box from scene configuration, custom presets changed from grouped display to flat display, prompts are now managed uniformly in the scene prompt management page.

### Bug Fixes
7. Fixed the issue where custom presets were lost after saving scenes, ensuring preset data is synchronized and updated.

===

## [0.5.23] - 2026-10-25

### 新功能
1. **首页额外场景展示**，当配置超过 2 个场景时，在场景卡片下方展示额外场景的名称和快捷键，采用微缩键帽风格设计，快捷键用小圆角背景高亮，呼应主卡片的键帽视觉语言。

### 体验优化
2. **首页布局间距优化**，移除场景快捷键区域的渐变背景色，移除统计卡片与上方的间距，让布局更紧凑干净。

3. **新版本提示间距优化**，在 Voconly 标题和新版本提示之间增加左边距，提升视觉呼吸感。

---

### New Features
1. **Additional scenes display on home page** - When more than 2 scenes are configured, additional scenes' names and shortcuts are displayed below the scene cards, using a mini keycap style design with shortcuts highlighted in small rounded backgrounds, echoing the keycap visual language of the main cards.

### Improvements
2. **Home page layout spacing optimized** - Removed the gradient background of the scene shortcut area, removed the spacing between the stats card and the content above, making the layout more compact and clean.

3. **New version badge spacing optimized** - Added left margin between the Voconly title and the new version badge for better visual breathing room.

===

## [0.5.22] - 2026-10-21

### 新功能
1. **历史记录原始文本对比**，支持查看 AI 润色前后的文本差异，新增差异高亮显示，直观展示修改内容。

### 体验优化
2. **LLM 错误提示优化**，支持中英文错误信息识别，错误状态改为两行显示，用户可清晰知道错误来源及原文已正常输出。

3. **左侧导航栏宽度修复**，修复历史记录 tab 切换时导航栏可能被压缩变窄的问题。

---

### New Features
1. **History original text comparison** - Support viewing text differences before and after AI polishing, with diff highlighting to show modifications intuitively.

### Improvements
2. **LLM error prompt optimized** - Support Chinese and English error message recognition, error status now displays in two lines, users can clearly know the error source and that original text has been output normally.

3. **Left sidebar width fixed** - Fixed the issue where the navigation bar might be compressed when switching to the history tab.

===

## [0.5.21] - 2026-10-12

### 新功能
1. **繁体中文输出支持**，用户可在系统设置中选择输出文字为繁体中文，转录结果和 LLM 处理结果将自动转换为繁体。

### 问题修复
2. **繁体输出设置保存修复**，修复系统设置中繁体中文选项无法保存的问题。

---

### New Features
1. **Traditional Chinese output support** - Users can select Traditional Chinese as output script in system settings, transcription results and LLM processed results will be automatically converted to Traditional Chinese.

### Bug Fixes
2. **Traditional Chinese setting save fixed** - Fixed the issue where Traditional Chinese option in system settings could not be saved.

===

## [0.5.20] - 2026-10-10

### 新功能
1. **移除 FFmpeg 依赖**，使用 Symphonia 库进行音频解码，彻底移除 FFmpeg 依赖，简化部署，减少应用体积，提升启动性能。

2. **流式转录大文件**，支持流式解码大音频文件进行转录，无需等待完整加载，大幅降低内存占用。

### 体验优化
3. **文件转录进度条优化**，进度条独立显示，不受 tab 切换影响，切换到其他页面后返回仍可看到进度。

4. **转录进度即时显示**，开始转录后立即显示进度条，提升用户体验。

7. **开机启动行为优化**，默认不再自动最小化到托盘，避免新用户困惑。用户可在设置中手动开启此功能。

### 问题修复
5. **快捷键状态残留修复**，修复快捷键监听启动时修饰键状态残留导致的错误拦截问题。

6. **快捷键显示优化**，优化快捷键显示格式，支持组合键格式化，字母和数字键显示更加友好。

---

### New Features
1. **FFmpeg dependency removed** - Switched to Symphonia library for audio decoding, completely removing FFmpeg dependency, simplifying deployment, reducing app size, and improving startup performance.

2. **Large file streaming transcription** - Support streaming decoding for large audio files, no need to wait for complete loading, significantly reducing memory usage.

### Improvements
3. **File transcription progress bar optimized** - Progress bar displays independently, unaffected by tab switching, remains visible when returning from other pages.

4. **Transcription progress instant display** - Progress bar shows immediately after transcription starts, improving user experience.

7. **Startup behavior optimized** - No longer minimizes to tray by default on startup, avoiding confusion for new users. Users can manually enable this feature in settings.

### Bug Fixes
5. **Shortcut state residue fixed** - Fixed issue where modifier key state residue on shortcut listener startup caused incorrect interception.

6. **Shortcut display optimized** - Improved shortcut display format, supporting combo key formatting, making letter and number key display more user-friendly.

===

## [0.5.19] - 2026-10-05

### 新功能
1. **开机启动后最小化到托盘**，应用开机启动后自动最小化到系统托盘，不显示主窗口，用户可在系统设置中自定义此行为，默认开启。

### 问题修复
2. **Provider API Key 保存问题修复**，修复更新已配置的 Provider 的 API Key 后无法保存新 API Key 的问题。

---

### New Features
1. **Minimize to tray on startup** - The app automatically minimizes to system tray on startup without showing the main window, users can customize this behavior in system settings, enabled by default.

### Bug Fixes
2. **Provider API Key save issue fixed** - Fixed the issue where updating API Key for a configured Provider could not save the new API Key.

===

## [0.5.18] - 2026-09-30

### 体验优化
1. **授权重启提示优化** - macOS 授权成功后显示重启提示对话框，用户可选择立即重启或稍后重启。

---

### Improvements
1. **Authorization restart prompt optimized** - Added restart prompt dialog after macOS permission granted, users can choose to restart now or later.

===

## [0.5.17] - 2026-09-30

### 问题修复
1. **内存检测错误修复** - 临时移除内存检测功能，修复单位转换错误导致的误报问题。

---

### Bug Fixes
1. **Memory detection error fixed** - Temporarily disabled memory detection to fix false warnings caused by unit conversion errors.

===

## [0.5.16] - 2026-09-29

### 问题修复
1. **macOS 快捷键问题修复**，修复了 macOS 功能键（如 Option，cmd）无法正常设置为快捷键问题，支持单键，也支持组合键作为快捷键。

### 体验优化
2. **键帽尺寸优化**，主界面快捷键键帽从 80px 增大到 90px，底座同步调整，视觉效果更加饱满醒目。

---

### Bug Fixes
1. **macOS shortcuts fixed** - Fixed issue where macOS modifier keys (e.g., Option, Cmd) could not be correctly set as shortcuts, supporting both single-key and combo-key shortcuts.

### Improvements
2. **Keypad size optimized** - Enlarged home keypad from 80px to 90px with matching base adjustment for more prominent visual presence.

===

## [0.5.14] - 2026-09-29

### 体验优化
1. **macOS 修饰键映射**，在 macOS 上正确显示 Option 和 Cmd 键名，而非 Alt 和 Windows，提供更符合平台习惯的快捷键显示。

2. **GitHub Star 展示**，在关于页面添加 GitHub Star 数量展示，方便用户了解项目热度并支持项目发展。

3. **系统快捷键干扰修复**，优化快捷键监听机制，只记录用户配置的相关键，避免系统快捷键（如 Win+D）干扰应用快捷键功能。

---

### Improvements
1. **macOS modifier key mapping** - Correctly displays Option and Cmd key names on macOS instead of Alt and Windows, providing platform-appropriate shortcut display.

2. **GitHub Star display** - Added GitHub Star count display in the About page, helping users see project popularity and support development.

3. **System shortcut interference fix** - Optimized shortcut listening mechanism to only track user-configured relevant keys, preventing system shortcuts (e.g., Win+D) from interfering with app shortcut functionality.

===

## [0.5.13] - 2026-09-27

### 体验优化
1. **文件转录体验优化**，禁止 Windows 控制台窗口闪烁，优化文件上传和进度显示交互，转录过程更加流畅。

2. **组合键优先机制**，实现组合键优先匹配，精确区分单独按键与组合键（如 ALT 与 ALT+.），避免误触发。

3. **修饰键处理优化**，DOM 层修饰键处理与 keyhook 层保持一致，只有配置了单独修饰键快捷键时才阻止系统行为，组合键前缀不再阻塞系统功能键。

---

### Improvements
1. **File transcription optimized** - Disabled Windows console window flashing, improved file upload and progress display interactions for smoother transcription process.

2. **Combo key priority mechanism** - Implemented combo key priority matching to precisely distinguish between single keys and combos (e.g., ALT vs ALT+.), preventing accidental triggers.

3. **Modifier key handling improved** - DOM layer modifier key handling now aligns with keyhook layer, only blocking system behavior when a standalone modifier shortcut is configured, allowing combo key prefixes to pass through to system.

===

## [0.5.12] - 2026-09-23

### 新功能
1. **文件转录功能**，新增文件转录功能，支持大文件自动分割转录，支持多种音频格式自动转换，在待转录界面显示最近转录记录，支持一键复制转录结果。

2. **AI 服务快捷开关**，首页顶部新增 AI 服务开关按钮（闪电图标），可快速启用/禁用 LLM 后处理功能，状态持久化保存。

### 体验优化
3. **快捷键卡片支持多键组合**，首页快捷键卡片现在支持显示多键组合（如右Alt+/），显示更加清晰。

4. **文件转录界面优化**，统一选择文件卡片与上传区域风格，视觉更加一致；优化进度条显示和配色，状态一目了然。

5. **组合键交互优化**，修复组合键误触发双击检测的问题，避免意外跳过 LLM 处理。

6. **按钮样式统一**，统一开始转录按钮样式并居中显示，视觉更加协调。

---

### New Features
1. **File transcription** - Added file transcription feature with auto-split for large files, auto-convert for various audio formats, recent transcription records display, and one-click copy support.

2. **AI service toggle** - Added AI service toggle button (lightning icon) on home page header to quickly enable/disable LLM post-processing, with persistent state storage.

### Improvements
3. **Shortcut card supports multi-key combinations** - Home shortcut card now displays multi-key combinations (e.g., RightAlt+/) more clearly.

4. **File transcription interface optimized** - Unified file selection card and upload area style for visual consistency; Improved progress bar display and colors for clear status indication.

5. **Combo key interaction improved** - Fixed combo key mistakenly triggering double-click detection, preventing accidental LLM skip.

6. **Button style unified** - Unified start transcription button style and centered it for better visual harmony.

===

## [0.5.11] - 2026-09-16

### 体验优化
1. **进度条时间预估优化**，调整默认预估时间为更保守的值，避免初次使用时显示过短时间导致等待焦虑。

2. **双击快捷键动效优化**，优化双击跳过 LLM 时的进度条动画效果，交互更加流畅自然。

3. **麦克风提示优化**，优化麦克风权限下方的提示内容，更加清晰易懂。

4. **Logo 显示统一**，统一各处 Logo 颜色显示，移除关于页面的灰度滤镜，视觉一致性更好。

5. **苹果安装引导**，添加 macOS 安装指导说明，帮助新用户快速完成安装配置。

---

### Improvements
1. **Progress bar time estimation optimized** - Adjusted default estimates to more conservative values, avoiding the anxiety of showing overly short times for new users.

2. **Double-click shortcut animation improved** - Optimized progress bar animation when double-clicking to skip LLM processing, making interactions smoother and more natural.

3. **Microphone prompt optimized** - Improved the prompt content below microphone permissions for better clarity.

4. **Logo display unified** - Unified Logo color display across the app, removed grayscale filter from About page for better visual consistency.

5. **macOS installation guide added** - Added macOS installation instructions to help new users complete setup quickly.

===

## [0.5.10] - 2026-09-12

### 新功能
1. **macOS 版本发布**，正式支持 Apple Silicon (M1/M2/M3) 芯片，提供原生 arm64 版本。

2. **macOS 自动更新**，支持应用内检测并安装新版本，与 Windows 版本保持一致的更新体验。

---

### New Features
1. **macOS Release** - Official support for Apple Silicon (M1/M2/M3) chips, providing native arm64 build.

2. **macOS Auto-Update** - Support for in-app update detection and installation, bringing the same update experience as the Windows version.

===

## [0.5.9] - 2026-09-11

### 体验优化
1. **药丸进度条背景优化**，进度条背景色调浅，视觉上更加柔和，提升整体视觉舒适度。

2. **双击延时优化**，优化双击识别的延时参数，提升交互响应体验。

3. **启动体验优化**，移除启动时的弹窗提示，启动过程更加流畅。

### 问题修复
4. **修复词典编辑问题**，修复词典词条无法编辑的问题，恢复正常编辑功能。

---

### Improvements
1. **Pill progress bar background optimized** - Lighter background color for a softer look, improving overall visual comfort.

2. **Double-click delay optimized** - Adjusted double-click recognition timing for better interaction responsiveness.

3. **Startup experience improved** - Removed startup popup, making the launch process smoother.

### Bug Fixes
4. **Fixed dictionary editing issue** - Fixed the problem where dictionary entries could not be edited, restoring normal editing functionality.

===
