plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.bbtred.redloop.hub"
    compileSdk = 36
    // Gleiche Kennung wie auf dem Handy, sonst dürfen die beiden nicht miteinander reden.
    defaultConfig { applicationId = "com.bbtred.redloop.hub"; minSdk = 30; targetSdk = 35; versionCode = 1_000_001; versionName = "1.0" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].java.srcDir("../geteilt")
}
dependencies { implementation("com.google.android.gms:play-services-wearable:19.0.0") }
