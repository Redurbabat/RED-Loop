plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.bbtred.redloop.hub"
    compileSdk = 36
    defaultConfig { applicationId = "com.bbtred.redloop.hub"; minSdk = 29; targetSdk = 36; versionCode = 1; versionName = "1.0" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].java.srcDir("../geteilt")
    // Für den Play Store. Datei und Passwörter kommen nur aus der Umgebung, nie aus dem Projekt.
    System.getenv("RED_KEYSTORE")?.let { keys -> signingConfigs.create("laden") { storeFile = file(keys); storePassword = System.getenv("RED_KEYSTORE_PASS"); keyAlias = System.getenv("RED_KEY_ALIAS") ?: "red-loop"; keyPassword = System.getenv("RED_KEY_PASS") ?: storePassword }; buildTypes["release"].signingConfig = signingConfigs["laden"] }
}
dependencies {
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
