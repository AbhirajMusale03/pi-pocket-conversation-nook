package com.abhiraj.pipocket

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Standalone native shell for Pi, Your Personal Ai.
 *
 * The whole web app runs inside the Android system WebView, so it never needs
 * Chrome or any other browser. Every web change on Vercel is picked up on the
 * next page load because the cache mode is network-first when online.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var banner: View
    private lateinit var bannerText: TextView
    private var updateInfo: UpdateInfo? = null
    private var pendingDownload: UpdateInfo? = null
    private var downloadId: Long = -1L
    private var geoOrigin: String? = null
    private var geoCallback: GeolocationPermissions.Callback? = null
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileChooserCallback
            fileChooserCallback = null
            if (callback == null) return@registerForActivityResult
            val uris = mutableListOf<Uri>()
            if (result.resultCode == Activity.RESULT_OK) {
                val data = result.data
                val clip = data?.clipData
                if (clip != null) {
                    for (index in 0 until clip.itemCount) {
                        clip.getItemAt(index)?.uri?.let { uris.add(it) }
                    }
                } else {
                    data?.data?.let { uris.add(it) }
                }
            }
            callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
        }

    private val locationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val granted = results.values.any { it }
            geoCallback?.invoke(geoOrigin, granted, false)
            geoOrigin = null
            geoCallback = null
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) DailyReminder.reschedule(this)
        }

    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
            if (id == -1L || id != downloadId) return
            when (UpdateInstaller.status(this@MainActivity, id)) {
                DownloadManager.STATUS_SUCCESSFUL -> {
                    downloadId = -1L
                    val apk = UpdateInstaller.apkFile(this@MainActivity)
                    if (apk.exists()) {
                        UpdateInstaller.install(this@MainActivity, apk)
                    } else {
                        runOnUiThread { showBanner(getString(R.string.update_failed)) }
                    }
                }
                DownloadManager.STATUS_FAILED -> {
                    downloadId = -1L
                    runOnUiThread { showBanner(getString(R.string.update_failed)) }
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setupWindow()
        setContentView(R.layout.activity_main)

        val root = findViewById<View>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(
                bars.left,
                bars.top,
                bars.right,
                maxOf(bars.bottom, ime.bottom),
            )
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(root)

        webView = findViewById(R.id.webView)
        banner = findViewById(R.id.updateBanner)
        bannerText = findViewById(R.id.updateBannerText)
        banner.setOnClickListener { onBannerTapped() }
        findViewById<View>(R.id.updateBannerClose).setOnClickListener {
            banner.visibility = View.GONE
        }

        setupWebView()

        if (savedInstanceState == null) {
            webView.loadUrl(BuildConfig.PI_HOME_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        ContextCompat.registerReceiver(
            this,
            downloadReceiver,
            IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED,
        )

        checkForUpdate()
    }

    private fun setupWindow() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.parseColor("#07070D")
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.parseColor("#07070D")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
    }

    private fun setupWebView() {
        webView.setBackgroundColor(Color.parseColor("#07070D"))
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.loadWithOverviewMode = true
        settings.useWideViewPort = true
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.mediaPlaybackRequiresUserGesture = false
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.allowFileAccess = false
        settings.setGeolocationEnabled(true)
        settings.userAgentString =
            settings.userAgentString + " PiPocketAndroid/" + BuildConfig.VERSION_NAME

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        // Lets the web app keep the native daily reminder in sync with its settings.
        webView.addJavascriptInterface(object {
            @JavascriptInterface
            fun setDailyReminder(enabled: Boolean, time: String) {
                runOnUiThread {
                    DailyReminder.setEnabled(this@MainActivity, enabled, time)
                    if (enabled) requestReminderPermissionIfNeeded()
                }
            }
        }, "PiAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                return openExternallyIfNeeded(request.url)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                CookieManager.getInstance().flush()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            /**
             * Opens the native Android photo/document picker for every web file input
             * anywhere in the app (chat composer, settings, profile). Uses the system
             * Storage Access Framework, so no storage permission is needed.
             */
            override fun onShowFileChooser(
                view: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                // Finish any older request cleanly before starting a new one.
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback

                val params = fileChooserParams
                val multiple = params?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                    val mimeTypes = normalizeMimeTypes(params?.acceptTypes)
                    if (mimeTypes.isNotEmpty()) {
                        putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
                    }
                }

                return try {
                    fileChooserLauncher.launch(
                        Intent.createChooser(intent, getString(R.string.pick_file)),
                    )
                    true
                } catch (_: ActivityNotFoundException) {
                    fileChooserCallback = null
                    filePathCallback?.onReceiveValue(null)
                    false
                }
            }

            /** Cleanly grants live location to the web app after the Android permission prompt. */
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?,
            ) {
                if (origin == null || callback == null) return
                val fine = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_FINE_LOCATION,
                ) == PackageManager.PERMISSION_GRANTED
                val coarse = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                ) == PackageManager.PERMISSION_GRANTED
                if (fine || coarse) {
                    callback.invoke(origin, true, false)
                    return
                }
                // Keep the newest request when the page asks again while the prompt is open.
                geoOrigin = origin
                geoCallback = callback
                locationPermissionLauncher.launch(
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION,
                    ),
                )
            }
        }
    }

    /** Asks for notification permission once on Android 13+ when reminders are switched on. */
    private fun requestReminderPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    /**
     * Turns HTML `accept` tokens into Android MIME types for EXTRA_MIME_TYPES.
     * Returns an empty array for "any file" so the picker shows everything.
     */
    private fun normalizeMimeTypes(acceptTypes: Array<String>?): Array<String> {
        if (acceptTypes == null || acceptTypes.isEmpty()) return emptyArray()
        val result = LinkedHashSet<String>()
        for (raw in acceptTypes) {
            val token = raw.trim().lowercase()
            if (token.isEmpty()) continue
            if (token == "*/*") return emptyArray()
            if (token.contains("/")) {
                result.add(token)
                continue
            }
            val extension = token.removePrefix(".")
            if (extension.isEmpty()) continue
            val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
            when {
                mime != null -> result.add(mime)
                extension == "md" || extension == "markdown" -> result.add("text/markdown")
            }
        }
        return result.toTypedArray()
    }

    /** Keeps every web page inside this app. Only non-web links (mail, phone, app links) leave it. */
    private fun openExternallyIfNeeded(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase()
        if (scheme == "http" || scheme == "https") return false
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (_: ActivityNotFoundException) {
            true
        }
    }

    private fun checkForUpdate() {
        val currentCode = BuildConfig.VERSION_CODE
        Thread {
            val latest = UpdateChecker.fetchLatest(currentCode) ?: return@Thread
            runOnUiThread {
                updateInfo = latest
                if (downloadId == -1L) showBanner(getString(R.string.update_banner_text))
            }
        }.start()
    }

    private fun showBanner(text: String) {
        bannerText.text = text
        banner.visibility = View.VISIBLE
    }

    private fun onBannerTapped() {
        val info = updateInfo ?: return
        if (downloadId != -1L) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingDownload = info
            startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName"),
                ),
            )
            return
        }
        startDownload(info)
    }

    private fun startDownload(info: UpdateInfo) {
        try {
            downloadId = UpdateInstaller.download(this, info)
            bannerText.text = getString(R.string.update_downloading)
        } catch (_: Exception) {
            downloadId = -1L
            bannerText.text = getString(R.string.update_failed)
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        val pending = pendingDownload
        if (pending != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls())) {
            pendingDownload = null
            startDownload(pending)
        }
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        webView.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(downloadReceiver)
        } catch (_: IllegalArgumentException) {
        }
        webView.destroy()
        super.onDestroy()
    }
}
