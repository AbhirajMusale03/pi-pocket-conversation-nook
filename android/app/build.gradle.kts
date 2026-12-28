import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreProps = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

fun envOrNull(name: String): String? = System.getenv(name)?.takeIf { it.isNotBlank() }

fun buildValue(name: String, env: String = name, fallback: String): String =
    (project.findProperty(name) as String?)?.takeIf { it.isNotBlank() }
        ?: envOrNull(env)
        ?: fallback

val piVersionName = buildValue("PI_VERSION_NAME", fallback = "1.0.0")
val piVersionCode = buildValue("PI_VERSION_CODE", fallback = "1").toInt()
val piAppUrl = buildValue("PI_APP_URL", fallback = "https://pi-pocket-conversation-nook.vercel.app")
val piUpdateRepo = buildValue("PI_UPDATE_REPO", fallback = "AbhirajMusale03/pi-pocket-conversation-nook")

val storeFilePath = envOrNull("ANDROID_KEYSTORE_FILE")
    ?: keystoreProps.getProperty("storeFile")?.takeIf { it.isNotBlank() }
    ?: "keystore/pi-pocket-release.jks"
val signingStorePassword = envOrNull("ANDROID_KEYSTORE_PASSWORD")
    ?: keystoreProps.getProperty("storePassword").orEmpty()
val signingKeyAlias = envOrNull("ANDROID_KEY_ALIAS")
    ?: keystoreProps.getProperty("keyAlias")?.takeIf { it.isNotBlank() }
    ?: "pipocket"
val signingKeyPassword = envOrNull("ANDROID_KEY_PASSWORD")
    ?: keystoreProps.getProperty("keyPassword").orEmpty()
val releaseKeystore = rootProject.file(storeFilePath)
val hasReleaseKeystore = releaseKeystore.exists() && signingStorePassword.isNotEmpty() && signingKeyPassword.isNotEmpty()

fun quoted(value: String): String = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

android {
    namespace = "com.abhiraj.pipocket"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.abhiraj.pipocket"
        minSdk = 24
        targetSdk = 35
        versionCode = piVersionCode
        versionName = piVersionName

        buildConfigField("String", "APP_URL", quoted(piAppUrl))
        buildConfigField("String", "UPDATE_REPO", quoted(piUpdateRepo))
        buildConfigField("String", "UPDATE_API_URL", quoted("https://api.github.com/repos/$piUpdateRepo/releases?per_page=10"))
        buildConfigField(
            "String",
            "UPDATE_FALLBACK_APK_URL",
            quoted("https://github.com/$piUpdateRepo/releases/latest/download/Pi-Your-Personal-Ai.apk"),
        )
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = releaseKeystore
                storePassword = signingStorePassword
                keyAlias = signingKeyAlias
                keyPassword = signingKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = if (hasReleaseKeystore) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
