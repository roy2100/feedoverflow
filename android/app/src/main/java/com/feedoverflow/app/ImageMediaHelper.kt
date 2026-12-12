package com.feedoverflow.app

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import androidx.core.content.FileProvider
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URI
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

data class LoadedImage(
    val bytes: ByteArray,
    val mimeType: String,
    val extension: String,
)

sealed class SaveImageResult {
    data object Saved : SaveImageResult()
    data class NeedsDocumentPicker(val image: LoadedImage, val filename: String) : SaveImageResult()
    data class Failed(val reason: String) : SaveImageResult()
}

object ImageMediaHelper {
    private const val MAX_IMAGE_BYTES = 30 * 1024 * 1024 // 30 MB
    private const val SHARED_DIR_NAME = "shared_images"
    private const val FILE_PROVIDER_SUFFIX = ".fileprovider"

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .followRedirects(true)
            .followSslRedirects(true)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()
    }

    fun fetchImage(imageUrl: String, serverUrl: String? = null): LoadedImage? {
        val trimmed = imageUrl.trim()
        if (trimmed.isEmpty()) return null

        if (trimmed.startsWith("data:", ignoreCase = true)) {
            return decodeDataUri(trimmed)
        }

        val uri = try {
            URI(trimmed)
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https") return null

        val reqBuilder = Request.Builder()
            .url(trimmed)
            .header("User-Agent", "FeedOverflow-Android/${BuildConfig.VERSION_NAME}")

        if (!serverUrl.isNullOrBlank() && ServerPrefs.isSameOrigin(trimmed, serverUrl)) {
            val cookie = runCatching { CookieManager.getInstance().getCookie(trimmed) }.getOrNull()
            if (!cookie.isNullOrBlank()) {
                reqBuilder.header("Cookie", cookie)
            }
        }

        return try {
            httpClient.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val body = resp.body ?: return null
                val contentLength = body.contentLength()
                if (contentLength > MAX_IMAGE_BYTES) return null

                val buffer = ByteArrayOutputStream()
                val chunk = ByteArray(8192)
                var total = 0
                body.byteStream().use { input ->
                    while (true) {
                        val read = input.read(chunk)
                        if (read == -1) break
                        total += read
                        if (total > MAX_IMAGE_BYTES) return null
                        buffer.write(chunk, 0, read)
                    }
                }
                val bytes = buffer.toByteArray()
                if (bytes.isEmpty()) return null
                val headerMime = resp.header("Content-Type")?.substringBefore(';')?.trim()
                val (mime, ext) = resolveMimeAndExtension(headerMime, trimmed, bytes)
                LoadedImage(bytes = bytes, mimeType = mime, extension = ext)
            }
        } catch (_: Exception) {
            null
        }
    }

    fun decodeSampledBitmap(bytes: ByteArray, maxDimensionPx: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sampleSize = 1
        val target = maxDimensionPx.coerceAtLeast(512)
        while (bounds.outWidth / sampleSize > target || bounds.outHeight / sampleSize > target) {
            sampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        return runCatching {
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts)
        }.getOrNull()
    }

    fun saveToGallery(context: Context, image: LoadedImage): SaveImageResult {
        val filename = buildFilename(image.extension)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return SaveImageResult.NeedsDocumentPicker(image, filename)
        }

        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, filename)
            put(MediaStore.Images.Media.MIME_TYPE, image.mimeType)
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/FeedOverflow")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }

        val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            ?: return SaveImageResult.Failed("MediaStore insert returned null")

        return try {
            resolver.openOutputStream(uri)?.use { out ->
                out.write(image.bytes)
            } ?: throw IllegalStateException("Failed to open output stream")

            val doneValues = ContentValues().apply {
                put(MediaStore.Images.Media.IS_PENDING, 0)
            }
            resolver.update(uri, doneValues, null, null)
            SaveImageResult.Saved
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            SaveImageResult.Failed(e.message ?: "save failed")
        }
    }

    fun buildShareIntent(context: Context, image: LoadedImage): Intent? {
        val dir = File(context.cacheDir, SHARED_DIR_NAME).apply { mkdirs() }
        pruneOldSharedFiles(dir)
        val file = File(dir, buildFilename(image.extension))
        return try {
            file.writeBytes(image.bytes)
            val authority = "${context.packageName}$FILE_PROVIDER_SUFFIX"
            val contentUri: Uri = FileProvider.getUriForFile(context, authority, file)
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = image.mimeType
                putExtra(Intent.EXTRA_STREAM, contentUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            Intent.createChooser(sendIntent, context.getString(R.string.image_action_share))
        } catch (_: Exception) {
            null
        }
    }

    fun resolveMimeAndExtension(
        headerMime: String?,
        url: String?,
        bytes: ByteArray,
    ): Pair<String, String> {
        val cleanHeader = headerMime?.lowercase(Locale.ROOT)?.trim()
        when (cleanHeader) {
            "image/png" -> return "image/png" to "png"
            "image/jpeg", "image/jpg" -> return "image/jpeg" to "jpg"
            "image/webp" -> return "image/webp" to "webp"
            "image/gif" -> return "image/gif" to "gif"
            "image/avif" -> return "image/avif" to "avif"
        }

        detectMagicMime(bytes)?.let { return it }

        val path = url?.substringBefore('?')?.substringBefore('#')?.lowercase(Locale.ROOT).orEmpty()
        return when {
            path.endsWith(".png") -> "image/png" to "png"
            path.endsWith(".webp") -> "image/webp" to "webp"
            path.endsWith(".gif") -> "image/gif" to "gif"
            path.endsWith(".avif") -> "image/avif" to "avif"
            else -> "image/jpeg" to "jpg"
        }
    }

    private fun detectMagicMime(bytes: ByteArray): Pair<String, String>? {
        if (bytes.size >= 8 &&
            bytes[0] == 0x89.toByte() &&
            bytes[1] == 0x50.toByte() &&
            bytes[2] == 0x4E.toByte() &&
            bytes[3] == 0x47.toByte()
        ) {
            return "image/png" to "png"
        }
        if (bytes.size >= 3 &&
            bytes[0] == 0xFF.toByte() &&
            bytes[1] == 0xD8.toByte() &&
            bytes[2] == 0xFF.toByte()
        ) {
            return "image/jpeg" to "jpg"
        }
        if (bytes.size >= 4 &&
            bytes[0] == 'G'.code.toByte() &&
            bytes[1] == 'I'.code.toByte() &&
            bytes[2] == 'F'.code.toByte() &&
            bytes[3] == '8'.code.toByte()
        ) {
            return "image/gif" to "gif"
        }
        if (bytes.size >= 12 &&
            bytes[0] == 'R'.code.toByte() &&
            bytes[1] == 'I'.code.toByte() &&
            bytes[2] == 'F'.code.toByte() &&
            bytes[3] == 'F'.code.toByte() &&
            bytes[8] == 'W'.code.toByte() &&
            bytes[9] == 'E'.code.toByte() &&
            bytes[10] == 'B'.code.toByte() &&
            bytes[11] == 'P'.code.toByte()
        ) {
            return "image/webp" to "webp"
        }
        return null
    }

    private fun decodeDataUri(uri: String): LoadedImage? {
        val commaIdx = uri.indexOf(',')
        if (commaIdx <= 5) return null
        val meta = uri.substring(5, commaIdx)
        if (!meta.contains(";base64", ignoreCase = true)) return null
        val rawMime = meta.substringBefore(';').trim()
        val encoded = uri.substring(commaIdx + 1)
        val bytes = try {
            Base64.decode(encoded, Base64.DEFAULT)
        } catch (_: Exception) {
            return null
        }
        if (bytes.isEmpty() || bytes.size > MAX_IMAGE_BYTES) return null
        val (mime, ext) = resolveMimeAndExtension(rawMime, null, bytes)
        return LoadedImage(bytes = bytes, mimeType = mime, extension = ext)
    }

    private fun buildFilename(ext: String): String {
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        return "FeedOverflow_${stamp}.$ext"
    }

    private fun pruneOldSharedFiles(dir: File) {
        val files = dir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
        if (files.size <= 10) return
        files.drop(10).forEach { runCatching { it.delete() } }
    }
}
