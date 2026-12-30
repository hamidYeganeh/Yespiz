package com.yespiz.yesride;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "RideDevice", permissions = {
    @Permission(alias = "alerts", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class RideDevice extends Plugin implements LocationListener {
    private static final String CHANNEL = "offers";
    private static final int OFFER = 37;
    private boolean watching;
    private boolean paused;

    // WebView handles consent. Supplement its fused fixes only during an active share.
    @PluginMethod public void gps(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            LocationManager manager = getContext().getSystemService(LocationManager.class);
            if (!Boolean.TRUE.equals(call.getBoolean("active"))) {
                stop();
            } else if (!paused && !watching && getContext().checkSelfPermission(
                    Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                try {
                    manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000, 0, this, Looper.getMainLooper());
                    watching = true;
                } catch (SecurityException | IllegalArgumentException ignored) {
                    // Location access changed or no GPS hardware. WebView remains available.
                }
            }
            call.resolve(new JSObject().put("watching", watching));
        });
    }

    @Override public void onLocationChanged(Location location) {
        if (!watching || !location.hasAccuracy()) return;
        JSObject fix = new JSObject();
        fix.put("latitude", location.getLatitude());
        fix.put("longitude", location.getLongitude());
        fix.put("accuracy", location.getAccuracy());
        fix.put("timestamp", location.getTime());
        notifyListeners("fix", fix);
    }
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}
    private void stop() {
        if (!watching) return;
        watching = false;
        getContext().getSystemService(LocationManager.class).removeUpdates(this);
    }
    @Override protected void handleOnResume() { paused = false; }
    @Override protected void handleOnPause() { paused = true; stop(); }
    @Override protected void handleOnDestroy() { stop(); }

    @PluginMethod public void enable(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("alerts") != PermissionState.GRANTED)
            requestPermissionForAlias("alerts", call, "permissionResult");
        else permissionResult(call);
    }
    @PermissionCallback private void permissionResult(PluginCall call) {
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Delivery offers", NotificationManager.IMPORTANCE_HIGH));
        call.resolve(new JSObject().put("granted", available(manager)));
    }
    private boolean available(NotificationManager manager) {
        if (!manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }
    @PluginMethod public void clearOffer(PluginCall call) {
        getContext().getSystemService(NotificationManager.class).cancel(OFFER);
        call.resolve();
    }
    @PluginMethod public void offer(PluginCall call) {
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        if (!available(manager)) {
            call.reject("Notifications disabled");
            return;
        }
        Intent open = new Intent(getContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(getContext(), 0, open, PendingIntent.FLAG_IMMUTABLE);
        boolean test = Boolean.TRUE.equals(call.getBoolean("test"));
        try {
            manager.notify(OFFER, new NotificationCompat.Builder(getContext(), CHANNEL)
                .setSmallIcon(R.drawable.ic_offer).setContentTitle("YesRide")
                .setContentText(test ? "Test notification" : "New delivery offer")
                .setContentIntent(tap).setAutoCancel(true).setTimeoutAfter(45000)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build());
            call.resolve();
        } catch (SecurityException e) { call.reject("Notifications disabled"); }
    }
}
