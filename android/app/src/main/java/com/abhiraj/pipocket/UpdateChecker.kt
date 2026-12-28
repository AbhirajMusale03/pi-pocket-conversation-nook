package com.abhiraj.pipocket

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class UpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String,
)

/**
 * Checks the latest GitHub Release of the repository for a newer native APK.
 *
 * The release body written by the GitHub Actions workflow contains:
 *   versionCode=<number>
 *   versionName=<text>
 */
object UpdateChecker {
    private const val REPO = "AbhirajMusale03/pi-pocket-conversation-nook"
    private const val RELEASE_TAG = "latest-android-apk"
    private const val API = "https://api.github.com/repos/$REPO/releases"

    /** Returns the newer release when a published APK is newer than [currentVersionCode]. */
    fun fetchLatest(currentVersionCode: Int): UpdateInfo? {
        val release = getJson("$API/tags/$RELEASE_TAG") ?: getJson("$API/latest") ?: return null
        val body = release.optString("body")
        val versionCode = Regex("versionCode=(\\d+)").find(body)?.groupValues?.get(1)?.toIntOrNull()
            ?: return null
        if (versionCode <= currentVersionCode) return null
        val versionName = Regex("versionName=([^\\s]+)").find(body)?.groupValues?.get(1)?.trim()
            ?: versionCode.toString()
        val assets = release.optJSONArray("assets") ?: return null
        var apkUrl: String? = null
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            if (asset.optString("name").endsWith(".apk", ignoreCase = true)) {
                apkUrl = asset.optString("browser_download_url")
                break
            }
        }
        if (apkUrl.isNullOrBlank()) return null
        return UpdateInfo(versionCode, versionName, apkUrl)
    }

    private fun getJson(url: String): JSONObject? {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "PiPocketAndroid/${BuildConfig.VERSION_NAME}")
            }
            if (connection.responseCode !in 200..299) return null
            val text = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            JSONObject(text)
        } catch (_: Exception) {
            null
        } finally {
            connection?.disconnect()
        }
    }
}
