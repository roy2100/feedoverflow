package com.feedoverflow.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.util.concurrent.Executors

class ImageViewerActivity : AppCompatActivity() {

    private lateinit var imageView: ZoomableImageView
    private lateinit var progressBar: ProgressBar
    private lateinit var errorView: TextView
    private lateinit var toolbar: View

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private var loadedImage: LoadedImage? = null
    private var pendingSaveImage: LoadedImage? = null
    private var toolbarVisible = true

    private val createDocumentLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val img = pendingSaveImage
        pendingSaveImage = null
        val uri = result.data?.data
        if (result.resultCode != RESULT_OK || uri == null || img == null) return@registerForActivityResult

        ioExecutor.execute {
            val saved = runCatching {
                contentResolver.openOutputStream(uri)?.use { it.write(img.bytes) } != null
            }.getOrDefault(false)
            runOnUiThread {
                val msg = if (saved) R.string.image_save_success else R.string.image_save_failed
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_image_viewer)

        imageView = findViewById(R.id.viewer_image)
        progressBar = findViewById(R.id.viewer_progress)
        errorView = findViewById(R.id.viewer_error)
        toolbar = findViewById(R.id.viewer_toolbar)

        val baseTopPad = toolbar.paddingTop
        val baseStartPad = toolbar.paddingStart
        val baseEndPad = toolbar.paddingEnd
        val baseBottomPad = toolbar.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(toolbar) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            view.setPaddingRelative(
                baseStartPad + bars.left,
                baseTopPad + bars.top,
                baseEndPad + bars.right,
                baseBottomPad,
            )
            insets
        }

        findViewById<View>(R.id.btn_viewer_close).setOnClickListener { finish() }
        findViewById<View>(R.id.btn_viewer_save).setOnClickListener { saveCurrentImage() }
        findViewById<View>(R.id.btn_viewer_share).setOnClickListener { shareCurrentImage() }

        imageView.onSingleTap = {
            toolbarVisible = !toolbarVisible
            toolbar.animate()
                .alpha(if (toolbarVisible) 1f else 0f)
                .setDuration(150)
                .withStartAction { if (toolbarVisible) toolbar.visibility = View.VISIBLE }
                .withEndAction { if (!toolbarVisible) toolbar.visibility = View.GONE }
                .start()
        }
        imageView.onDismissDrag = { finish() }

        val imageUrl = intent.getStringExtra(EXTRA_IMAGE_URL).orEmpty()
        val serverUrl = intent.getStringExtra(EXTRA_SERVER_URL)
        if (imageUrl.isBlank()) {
            finish()
            return
        }

        loadImage(imageUrl, serverUrl)
    }

    override fun onDestroy() {
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun loadImage(imageUrl: String, serverUrl: String?) {
        val maxDim = (maxOf(resources.displayMetrics.widthPixels, resources.displayMetrics.heightPixels) * 2)
            .coerceIn(1080, 4096)

        ioExecutor.execute {
            val fetched = ImageMediaHelper.fetchImage(this, imageUrl, serverUrl)
            val bitmap = fetched?.let { ImageMediaHelper.decodeSampledBitmap(it.bytes, maxDim) }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                progressBar.visibility = View.GONE
                if (fetched == null || bitmap == null) {
                    errorView.visibility = View.VISIBLE
                    return@runOnUiThread
                }
                loadedImage = fetched
                imageView.setImageBitmap(bitmap)
            }
        }
    }

    private fun saveCurrentImage() {
        val img = loadedImage ?: return
        ioExecutor.execute {
            val res = ImageMediaHelper.saveToGallery(this, img)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                when (res) {
                    is SaveImageResult.Saved -> {
                        Toast.makeText(this, R.string.image_save_success, Toast.LENGTH_SHORT).show()
                    }
                    is SaveImageResult.NeedsDocumentPicker -> {
                        pendingSaveImage = res.image
                        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = res.image.mimeType
                            putExtra(Intent.EXTRA_TITLE, res.filename)
                        }
                        try {
                            createDocumentLauncher.launch(intent)
                        } catch (_: ActivityNotFoundException) {
                            pendingSaveImage = null
                            Toast.makeText(this, R.string.image_save_failed, Toast.LENGTH_SHORT).show()
                        }
                    }
                    is SaveImageResult.Failed -> {
                        Toast.makeText(this, R.string.image_save_failed, Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    private fun shareCurrentImage() {
        val img = loadedImage ?: return
        ioExecutor.execute {
            val shareIntent = ImageMediaHelper.buildShareIntent(this, img)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (shareIntent == null) {
                    Toast.makeText(this, R.string.image_share_failed, Toast.LENGTH_SHORT).show()
                } else {
                    startActivity(shareIntent)
                }
            }
        }
    }

    companion object {
        const val EXTRA_IMAGE_URL = "extra_image_url"
        const val EXTRA_SERVER_URL = "extra_server_url"

        fun createIntent(context: Context, imageUrl: String, serverUrl: String?): Intent {
            return Intent(context, ImageViewerActivity::class.java).apply {
                putExtra(EXTRA_IMAGE_URL, imageUrl)
                if (!serverUrl.isNullOrBlank()) {
                    putExtra(EXTRA_SERVER_URL, serverUrl)
                }
            }
        }
    }
}
