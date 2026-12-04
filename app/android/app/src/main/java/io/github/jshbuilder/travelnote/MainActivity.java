package io.github.jshbuilder.travelnote;

import android.os.Bundle;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BgUploadPlugin.class); // 백그라운드 업로드 (화면 JS: Capacitor.Plugins.BgUpload)
        super.onCreate(savedInstanceState);
        // 뒤로가기: 화면(웹)이 열린 창 닫기·이전 화면으로 처리. 더 갈 곳이 없으면 앱을 끄지 않고 내림 (업로드 계속)
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    moveTaskToBack(true);
                    return;
                }
                getBridge().getWebView().evaluateJavascript(
                        "(function(){try{return window.__appBack&&window.__appBack()?'y':'n'}catch(e){return 'n'}})()",
                        v -> {
                            if (!"\"y\"".equals(v)) moveTaskToBack(true);
                        });
            }
        });
    }
}
