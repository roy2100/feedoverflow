package com.feedoverflow.app

import org.junit.Assert.assertEquals
import org.junit.Test

class ImageMediaHelperTest {

    @Test
    fun resolveMimeAndExtension_prefersHeaderThenMagicBytesThenPath() {
        assertEquals(
            "image/png" to "png",
            ImageMediaHelper.resolveMimeAndExtension("image/png", "https://x/a.jpg", byteArrayOf()),
        )
        assertEquals(
            "image/jpeg" to "jpg",
            ImageMediaHelper.resolveMimeAndExtension("image/jpg", null, byteArrayOf()),
        )

        // PNG magic bytes win when header is generic octet-stream.
        val pngMagic = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
        assertEquals(
            "image/png" to "png",
            ImageMediaHelper.resolveMimeAndExtension("application/octet-stream", "https://x/img", pngMagic),
        )

        // WebP magic bytes.
        val webpMagic = "RIFF0000WEBP".toByteArray(Charsets.US_ASCII)
        assertEquals(
            "image/webp" to "webp",
            ImageMediaHelper.resolveMimeAndExtension(null, "https://x/img", webpMagic),
        )

        // Fallback to URL path extension, then JPEG default.
        assertEquals(
            "image/gif" to "gif",
            ImageMediaHelper.resolveMimeAndExtension(null, "https://x/anim.gif?v=1", byteArrayOf(1, 2, 3)),
        )
        assertEquals(
            "image/jpeg" to "jpg",
            ImageMediaHelper.resolveMimeAndExtension(null, "https://x/image", byteArrayOf(1, 2, 3)),
        )
    }
}
