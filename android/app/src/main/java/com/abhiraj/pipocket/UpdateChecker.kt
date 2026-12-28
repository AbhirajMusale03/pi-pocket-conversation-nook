package com.abhiraj.pipocket

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Lightweight native update check against the GitHub Releases of this repository.
 * The newest non-draft, non-prerelease release that ships an .apk is compared with
 * the installed versionName (for example "android-v1.0.12" -> 1.0.12).
 */
object UpdateChecker {

    data class ReleaseInfo(
        val versionName: String,
        val apkUrl: String,
        val htmlUrl: String,
        val notes: String,
    )

    private val versionRegex = Regex("(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?")

    fun versionParts(value: String): List<Int> {
        val match = versionRegex.find(value.trim()) ?: return emptyList()
        return match.groupValues.drop(1).mapNotNull { it.toIntOrNull() }
    }

    fun isNewer(remote: String, current: String): Boolean {
        val remoteParts = versionParts(remote)
        val currentParts = versionParts(current)
        if (remoteParts.isEmpty()) return false
        val size = maxOf(remoteParts.size, currentParts.size, 3)
        for (index in 0 until size) {
            val remotePart = remoteParts.getOrElse(index) { 0 }
            val currentPart = currentParts.getOrElse(index) { 0 }
            if (remotePart != currentPart) return remotePart > currentPart
        }
        return false
    }

    /** Returns the newest release that carries an APK asset, or null when offline / none exists. */
    fun fetchLatest(releasesUrl: String, userAgent: String): ReleaseInfo? {
        val body = httpGet(releasesUrl, userAgent) ?: return null
        val releases: JSONArray = try {
            JSONArray(body)
        } catch (_: Exception) {
            return null
        }
        for (index in 0 until releases.length()) {
            val release: JSONObject = releases.optJSONObject(index) ?: continue
            if (release.optBoolean("draft", false) || release.optBoolean("prerelease", false)) continue
            val apkUrl = findApkAsset(release) ?: continue
            val tag = release.optString("tag_name", "")
            val name = release.optString("name", "")
            val version = versionParts(tag).joinToString(".").ifBlank {
                versionParts(name).joinToString(".")
            }
            if (version.isBlank()) continue
            return ReleaseInfo(
                versionName = version,
                apkUrl = apkUrl,
                htmlUrl = release.optString("html_url", ""),
                notes = release.optString("body", ""),
            )
        }
        return null
    }

    private fun findApkAsset(release: JSONObject): String? {
        val assets = release.optJSONArray("assets") ?: return null
        for (index in 0 until assets.length()) {
            val asset = assets.optJSONObject(index) ?: continue
            val name = asset.optString("name", "")
            if (!name.endsWith(".apk", ignoreCase = true)) continue
            val url = asset.optString("browser_download_url", "")
            if (url.isNotBlank()) return url
        }
        return null
    }

    private fun httpGet(url: String, userAgent: String): String? {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", userAgent)
            }
            if (connection.responseCode !in 200..299) return null
            connection.inputStream.bufferedReader().use { it.readText() }
        } catch (_: Exception) {
            null
        } finally {
            connection?.disconnect()
        }
    }
}
