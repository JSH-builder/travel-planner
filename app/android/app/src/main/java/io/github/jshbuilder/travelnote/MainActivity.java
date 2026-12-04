package io.github.jshbuilder.travelnote;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BgUploadPlugin.class); // 백그라운드 업로드 (화면 JS: Capacitor.Plugins.BgUpload)
        super.onCreate(savedInstanceState);
    }
}
