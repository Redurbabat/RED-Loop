package com.bbtred.redloop.hub

import android.app.Activity
import android.app.KeyguardManager
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal

/** Fingerabdruck, Gesicht oder Code des Geräts. Ohne Bildschirmsperre geht das Freigeben nicht. */
fun Activity.finger(title: String, no: (String) -> Unit, yes: () -> Unit) {
    if (!getSystemService(KeyguardManager::class.java).isDeviceSecure) return no("Stelle zuerst eine Bildschirmsperre ein. Ohne sie geht das Freigeben nur am Rechner.")
    val ask = BiometricPrompt.Builder(this).setTitle("Freigeben").setDescription(title)
    if (Build.VERSION.SDK_INT >= 30) ask.setAllowedAuthenticators(Authenticators.BIOMETRIC_STRONG or Authenticators.DEVICE_CREDENTIAL) else @Suppress("DEPRECATION") ask.setDeviceCredentialAllowed(true)
    ask.build().authenticate(CancellationSignal(), mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = yes()
        override fun onAuthenticationError(code: Int, text: CharSequence) { if (code != BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED && code != BiometricPrompt.BIOMETRIC_ERROR_CANCELED) no(text.toString()) }
    })
}
