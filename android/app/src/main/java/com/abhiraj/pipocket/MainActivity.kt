package com.abhiraj.pipocket

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.updatePadding
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    private lateinit var root: View
    private lateinit var webView: WebView
    private lateinit var updateBanner: View
    private lateinit var updateBannerText: TextView
    private lateinit var updateBannerClose: View
    private lateinit var prefs: SharedPreferences

    private val updateExecutor = Executors.newSingleThreadExecutor()
    private var updateInfo: UpdateChecker.ReleaseInfo? = null
    private var updateChecking = false
    private var lastUpdateCheckAt = 0L
    private var lastBackPressedAt = 0L
    private var pendingInstallAfterPermission = false
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val appHost: String by lazy { Uri.parse(BuildConfig.APP_URL).host.orEmpty().lowercase() }

    private val fileChooserLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = fileChooserCallback
        fileChooserCallback = null
        if (callback == null) return@registerForActivityResult
        val data = result.data
        val uris: Array<Uri>? = when {
            result.resultCode != RESULT_OK || data == null -> null
            data.clipData != null -> {
                val clip = data.clipData!!
                Array(clip.itemCount) { index -> clip.getItemAt(index).uri }
            }
            data.data != null -> arrayOf(data.data!!)
            else -> null
        }
        callback.onReceiveValue(uris)
    }

    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
            val completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
            val expectedId = prefs.getLong(KEY_UPDATE_DOWNLOAD_ID, -1L)
            if (completedId == -1L || completedId != expectedId) return
            prefs.edit().remove(KEY_UPDATE_DOWNLOAD_ID).apply()
            val file = updateApkFile()
            if (downloadSucceeded(completedId) && file.exists() && file.length() > 0) {
                resetUpdateBannerText()
                installApk(file)
            } else {
                resetUpdateBannerText()
                Toast.makeText(this@MainActivity, "The update download did not finish. Tap the banner to try again.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            if (webView.canGoBack()) {
                webView.goBack()
                return
            }
            val now = System.currentTimeMillis()
            if (now - lastBackPressedAt < DOUBLE_BACK_MS) {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
                return
            }
            lastBackPressedAt = now
            Toast.makeText(this@MainActivity, "Press back again to leave Pi.", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        configureWindow()
        setContentView(R.layout.activity_main)

        root = findViewById(R.id.root)
        webView = findViewById(R.id.web_view)
        updateBanner = findViewById(R.id.update_banner)
        updateBannerText = findViewById(R.id.update_banner_text)
        updateBannerClose = findViewById(R.id.update_banner_close)

        applyEdgeToEdgeInsets()
        setupWebView()
        setupUpdateBanner()
        registerDownloadReceiver()
        onBackPressedDispatcher.addCallback(this, backCallback)

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(BuildConfig.APP_URL)
        }
    }

    private fun configureWindow() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val cosmic = Color.parseColor(COSMIC_BG_HEX)
        window.statusBarColor = cosmic
        window.navigationBarColor = cosmic
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
    }

    private fun applyEdgeToEdgeInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.updatePadding(
                left = bars.left,
                top = bars.top,
                right = bars.right,
                bottom = maxOf(bars.bottom, ime.bottom),
            )
            insets
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.setSupportMultipleWindows(false)
        settings.loadsImagesAutomatically = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.userAgentString = settings.userAgentString + " PiPocketAndroid/" + BuildConfig.VERSION_NAME
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.safeBrowsingEnabled = true
        }

        webView.setBackgroundColor(Color.parseColor(COSMIC_BG_HEX))
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                if (scheme == "http" || scheme == "https") {
                    if (uri.host?.lowercase() == appHost) return false
                    if (uri.path.orEmpty().endsWith(".apk", ignoreCase = true)) {
                        enqueueWebDownload(uri.toString(), "Pi-Your-Personal-Ai.apk", "application/vnd.android.package-archive", false)
                        return true
                    }
                    openExternally(uri)
                    return true
                }
                if (scheme == "javascript" || scheme == "about" || scheme == "data") return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } catch (_: ActivityNotFoundException) {
                    true
                }
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    Toast.makeText(this@MainActivity, "Could not reach Pi. Please check your internet connection.", Toast.LENGTH_SHORT).show()
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    fileChooserCallback = null
                    filePathCallback?.onReceiveValue(null)
                    false
                }
            }
        }

        webView.setDownloadListener { url, _userAgent, contentDisposition, mimetype, _contentLength ->
            if (url.startsWith("http", ignoreCase = true)) {
                val fileName = URLUtil.guessFileName(url, contentDisposition, mimetype) ?: "download"
                enqueueWebDownload(url, fileName, mimetype, true)
            } else if (url.startsWith("data:", ignoreCase = true)) {
                Toast.makeText(this@MainActivity, "This file can be saved from a regular browser.", Toast.LENGTH_SHORT).show()
            }
        }

        // Block accidental WebView debugging exposure while keeping the app fast.
        WebView.setWebContentsDebuggingEnabled(false)
    }

    private fun setupUpdateBanner() {
        updateBanner.setOnClickListener { onUpdateBannerTapped() }
        updateBannerClose.setOnClickListener { dismissUpdateBanner() }
    }

    private fun registerDownloadReceiver() {
        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        ContextCompat.registerReceiver(this, downloadReceiver, filter, ContextCompat.RECEIVER_EXPORTED)
    }

    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No app can open this link.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun enqueueWebDownload(url: String, fileName: String, mimeType: String, showNotification: Boolean) {
        try {
            val request = DownloadManager.Request(Uri.parse(url))
                .setTitle(fileName)
                .setDescription("Downloading file…")
                .setMimeType(mimeType.ifBlank { "application/octet-stream" })
                .setNotificationVisibility(
                    if (showNotification) DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                    else DownloadManager.Request.VISIBILITY_VISIBLE,
                )
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, fileName)
            (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            Toast.makeText(this, "Download started.", Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            Toast.makeText(this, "Could not start the download.", Toast.LENGTH_SHORT).show()
        }
    }

    // ---- Native update banner ----

    private fun checkForUpdate(force: Boolean) {
        if (updateChecking) return
        val now = System.currentTimeMillis()
        if (!force && now - lastUpdateCheckAt < UPDATE_CHECK_INTERVAL_MS) return
        updateChecking = true
        lastUpdateCheckAt = now
        updateExecutor.execute {
            val info = UpdateChecker.fetchLatest(
                BuildConfig.UPDATE_API_URL,
                "PiPocket/${BuildConfig.VERSION_NAME} (Android)",
            )
            runOnUiThread {
                updateChecking = false
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (info == null) return@runOnUiThread
                updateInfo = info
                if (UpdateChecker.isNewer(info.versionName, BuildConfig.VERSION_NAME)) {
                    if (prefs.getString(KEY_DISMISSED_VERSION, "") != info.versionName) {
                        resetUpdateBannerText()
                        showUpdateBanner()
                    }
                } else if (prefs.getString(KEY_DOWNLOADED_VERSION, "") != info.versionName) {
                    // A newer update is already installed; clear stale download state.
                    updateBanner.visibility = View.GONE
                }
            }
        }
    }

    private fun showUpdateBanner() {
        if (updateBanner.visibility == View.VISIBLE) return
        updateBanner.alpha = 0f
        updateBanner.translationY = -24f
        updateBanner.visibility = View.VISIBLE
        updateBanner.animate()
            .alpha(1f)
            .translationY(0f)
            .setDuration(320L)
            .start()
    }

    private fun dismissUpdateBanner() {
        val version = updateInfo?.versionName
        if (version != null) {
            prefs.edit().putString(KEY_DISMISSED_VERSION, version).apply()
        }
        updateBanner.animate()
            .alpha(0f)
            .translationY(-24f)
            .setDuration(220L)
            .withEndAction {
                updateBanner.visibility = View.GONE
                updateBanner.alpha = 1f
                updateBanner.translationY = 0f
            }
            .start()
    }

    private fun resetUpdateBannerText() {
        updateBannerText.setText(R.string.update_banner_default)
        updateBannerClose.visibility = View.VISIBLE
        updateBanner.animate().cancel()
        updateBanner.alpha = 1f
        updateBanner.translationY = 0f
        updateBanner.visibility = View.VISIBLE
    }

    private fun showDownloadingState() {
        updateBannerText.setText(R.string.update_banner_downloading)
        updateBannerClose.visibility = View.GONE
    }

    private fun onUpdateBannerTapped() {
        val info = updateInfo ?: return
        val apk = updateApkFile()

        val activeId = prefs.getLong(KEY_UPDATE_DOWNLOAD_ID, -1L)
        if (activeId != -1L) {
            if (downloadSucceeded(activeId) && apk.exists() && apk.length() > 0) {
                prefs.edit().remove(KEY_UPDATE_DOWNLOAD_ID).apply()
                resetUpdateBannerText()
                installApk(apk)
            } else {
                Toast.makeText(this, "The update is still downloading…", Toast.LENGTH_SHORT).show()
            }
            return
        }

        val alreadyDownloaded = apk.exists() && apk.length() > 0 &&
            prefs.getString(KEY_DOWNLOADED_VERSION, "") == info.versionName
        if (alreadyDownloaded) {
            installApk(apk)
            return
        }

        startUpdateDownload(info)
    }

    private fun startUpdateDownload(info: UpdateChecker.ReleaseInfo) {
        val apk = updateApkFile()
        if (apk.exists()) apk.delete()
        val url = info.apkUrl.ifBlank { BuildConfig.UPDATE_FALLBACK_APK_URL }
        val request = DownloadManager.Request(Uri.parse(url))
            .setTitle("Pi, Your Personal Ai v${info.versionName}")
            .setDescription("Downloading native app update…")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setMimeType(APK_MIME)
            .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, APK_FILE_NAME)
        try {
            val id = (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            prefs.edit()
                .putLong(KEY_UPDATE_DOWNLOAD_ID, id)
                .putString(KEY_DOWNLOADED_VERSION, info.versionName)
                .apply()
            showDownloadingState()
        } catch (_: Exception) {
            Toast.makeText(this, "Could not start the update download.", Toast.LENGTH_LONG).show()
        }
    }

    private fun downloadSucceeded(downloadId: Long): Boolean {
        val manager = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val cursor = manager.query(DownloadManager.Query().setFilterById(downloadId)) ?: return false
        cursor.use {
            if (!it.moveToFirst()) return false
            val status = it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            return status == DownloadManager.STATUS_SUCCESSFUL
        }
    }

    private fun updateApkFile(): File =
        File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), APK_FILE_NAME)

    private fun installApk(file: File) {
        if (!file.exists() || file.length() == 0L) {
            Toast.makeText(this, "The update file is missing. Tap the banner to download it again.", Toast.LENGTH_LONG).show()
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingInstallAfterPermission = true
            Toast.makeText(this, "Allow Pi to install the update, then come back.", Toast.LENGTH_LONG).show()
            try {
                startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:$packageName"),
                    ),
                )
            } catch (_: Exception) {
                Toast.makeText(this, "Please allow installs from unknown apps for Pi in Settings.", Toast.LENGTH_LONG).show()
            }
            return
        }
        pendingInstallAfterPermission = false
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, APK_MIME)
                clipData = ClipData.newRawUri("apk", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No Android installer is available on this device.", Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
            Toast.makeText(this, "Could not open the installer. Please try again.", Toast.LENGTH_LONG).show()
        }
    }

    // ---- Lifecycle ----

    override fun onResume() {
        super.onResume()
        webView.onResume()
        if (pendingInstallAfterPermission && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls())) {
            pendingInstallAfterPermission = false
            installApk(updateApkFile())
        }
        checkForUpdate(force = false)
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        webView.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(downloadReceiver)
        } catch (_: Exception) {
            // Receiver was already unregistered.
        }
        updateExecutor.shutdownNow()
        try {
            updateExecutor.awaitTermination(1, TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val COSMIC_BG_HEX = "#07070D"
        private const val APK_MIME = "application/vnd.android.package-archive"
        private const val APK_FILE_NAME = "Pi-Your-Personal-Ai.apk"
        private const val PREFS_NAME = "pi_pocket_prefs"
        private const val KEY_DISMISSED_VERSION = "dismissed_version"
        private const val KEY_UPDATE_DOWNLOAD_ID = "update_download_id"
        private const val KEY_DOWNLOADED_VERSION = "downloaded_version"
        private const val DOUBLE_BACK_MS = 2_000L
        private const val UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000L
    }
}
