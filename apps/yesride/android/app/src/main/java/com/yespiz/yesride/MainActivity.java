package com.yespiz.yesride;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(RideDevice.class);
        super.onCreate(state);
    }
}
