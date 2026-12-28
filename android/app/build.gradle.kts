import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val versionProps = Properties().apply {
    val file = rootProject.file("version.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

val appVersionCode = (project.findProperty("versionCode") as String?)?.toIntOrNull()
    ?: versionProps.getProperty("versionCode", "1").toInt()
val appVersionName = (project.findProperty("versionName") as String?)?.takeIf { it.isNotBlank() }
    ?: versionProps.getProperty("versionName", "1.0.0")
val piHomeUrl = (project.findProperty("piHomeUrl") as String?)?.takeIf { it.isNotBlank() }
    ?: "https://pi-pocket-conversation-nook.vercel.app/"

android {
    namespace = "com.abhiraj.pipocket"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.abhiraj.pipocket"
        minSdk = 24
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName
        buildConfigField("String", "PI_HOME_URL", "\"$piHomeUrl\"")
    }

    signingConfigs {
        create("release") {
            val envStore = System.getenv("ANDROID_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
            storeFile = if (envStore != null) file(envStore) else rootProject.file("app/pi-pocket-release.keystore")
            storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")?.takeIf { it.isNotBlank() } ?: "pipocket"
            keyAlias = System.getenv("ANDROID_KEY_ALIAS")?.takeIf { it.isNotBlank() } ?: "pipocket"
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")?.takeIf { it.isNotBlank() } ?: "pipocket"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = signingConfigs.getByName("release")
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
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
