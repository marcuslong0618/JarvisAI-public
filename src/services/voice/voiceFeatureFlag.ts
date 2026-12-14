/**
 * 移动端语音与语音转文字统一软开关。
 *
 * 当前版本暂时软下线 STT / 实时语音模式 / TTS 朗读入口；
 * 保留底层 `src/services/voice/` 与 `VoiceModeModal.tsx`，
 * 后续恢复时只需改回 `true`。
 */
export const ENABLE_VOICE_FEATURES = false;
