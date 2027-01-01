package cn.trumpcard.jarvis.minilinux.aidl;

import cn.trumpcard.jarvis.minilinux.aidl.IMiniLinuxCallback;

interface IJarvisMiniLinuxService {
    // === v0.1.0 frozen methods (order and signatures must remain unchanged) ===
    String getPluginInfo();
    void bootstrapRuntime(String packagesJson, IMiniLinuxCallback callback);
    void execCommand(String requestId, String command, String workspaceDir, int timeoutMs, String envJson, IMiniLinuxCallback callback);
    boolean cancelCommand(String requestId);

    // === v0.2.0 backward-compatible extensions ===
    String manageWorkspaces(String actionJson);
    String workspaceFileOp(String opJson);
    void execCommandV2(String requestId, String optionsJson, IMiniLinuxCallback callback);
    String manageRuntimeHealth(String actionJson);
}
