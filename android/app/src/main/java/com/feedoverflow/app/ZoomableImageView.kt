package com.feedoverflow.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Matrix
import android.graphics.PointF
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.appcompat.widget.AppCompatImageView
import kotlin.math.abs

/**
 * Minimal dependency-free pinch-to-zoom ImageView supporting:
 * - Pinch zoom (1x .. 5x)
 * - Double-tap toggle (1x <-> 2.5x)
 * - Panning with viewport bounds clamping
 * - Single-tap callback (toggle toolbar visibility)
 * - Vertical pull-down-to-dismiss gesture when at 1x scale
 */
class ZoomableImageView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : AppCompatImageView(context, attrs) {

    var onSingleTap: (() -> Unit)? = null
    var onDismissDrag: (() -> Unit)? = null

    private val drawMatrix = Matrix()
    private val matrixValues = FloatArray(9)
    private var baseScale = 1f
    private var currentScale = 1f

    private var activePointerId = MotionEvent.INVALID_POINTER_ID
    private val lastTouch = PointF()
    private var isDragging = false
    private var dismissOffsetY = 0f

    private val scaleDetector = ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val factor = detector.scaleFactor
                if (!factor.isFinite() || factor <= 0f) return false
                val target = (currentScale * factor).coerceIn(MIN_SCALE, MAX_SCALE)
                val applied = target / currentScale
                if (applied != 1f) {
                    drawMatrix.postScale(applied, applied, detector.focusX, detector.focusY)
                    currentScale = target
                    clampTranslation()
                    imageMatrix = drawMatrix
                }
                return true
            }
        },
    )

    private val gestureDetector = GestureDetector(
        context,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                onSingleTap?.invoke()
                return true
            }

            override fun onDoubleTap(e: MotionEvent): Boolean {
                if (currentScale > 1.05f) {
                    fitImageToView()
                } else {
                    val target = DOUBLE_TAP_SCALE
                    val applied = target / currentScale
                    drawMatrix.postScale(applied, applied, e.x, e.y)
                    currentScale = target
                    clampTranslation()
                    imageMatrix = drawMatrix
                }
                return true
            }
        },
    )

    init {
        scaleType = ScaleType.MATRIX
    }

    override fun setImageDrawable(drawable: Drawable?) {
        super.setImageDrawable(drawable)
        fitImageToView()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        fitImageToView()
    }

    fun fitImageToView() {
        val d = drawable ?: return
        val viewW = width.toFloat()
        val viewH = height.toFloat()
        val imgW = d.intrinsicWidth.toFloat()
        val imgH = d.intrinsicHeight.toFloat()
        if (viewW <= 0f || viewH <= 0f || imgW <= 0f || imgH <= 0f) return

        val scale = minOf(viewW / imgW, viewH / imgH)
        val dx = (viewW - imgW * scale) / 2f
        val dy = (viewH - imgH * scale) / 2f

        drawMatrix.reset()
        drawMatrix.postScale(scale, scale)
        drawMatrix.postTranslate(dx, dy)
        baseScale = scale
        currentScale = 1f
        dismissOffsetY = 0f
        translationY = 0f
        alpha = 1f
        imageMatrix = drawMatrix
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        gestureDetector.onTouchEvent(event)

        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                activePointerId = event.getPointerId(0)
                lastTouch.set(event.x, event.y)
                isDragging = true
                dismissOffsetY = 0f
            }

            MotionEvent.ACTION_MOVE -> {
                if (scaleDetector.isInProgress) {
                    isDragging = false
                    resetDismissPreview()
                    return true
                }
                val idx = event.findPointerIndex(activePointerId)
                if (idx >= 0 && isDragging) {
                    val x = event.getX(idx)
                    val y = event.getY(idx)
                    val dx = x - lastTouch.x
                    val dy = y - lastTouch.y
                    lastTouch.set(x, y)

                    if (currentScale > 1.02f) {
                        drawMatrix.postTranslate(dx, dy)
                        clampTranslation()
                        imageMatrix = drawMatrix
                    } else if (dismissOffsetY != 0f || abs(dy) > abs(dx)) {
                        dismissOffsetY += dy
                        translationY = dismissOffsetY
                        val fade = (1f - abs(dismissOffsetY) / (height.coerceAtLeast(1) * 0.6f))
                            .coerceIn(0.35f, 1f)
                        alpha = fade
                    }
                }
            }

            MotionEvent.ACTION_POINTER_UP -> {
                val pointerIndex = event.actionIndex
                if (event.getPointerId(pointerIndex) == activePointerId) {
                    val newIndex = if (pointerIndex == 0) 1 else 0
                    activePointerId = event.getPointerId(newIndex)
                    lastTouch.set(event.getX(newIndex), event.getY(newIndex))
                }
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                activePointerId = MotionEvent.INVALID_POINTER_ID
                isDragging = false
                if (currentScale <= 1.02f && abs(dismissOffsetY) > dismissThresholdPx()) {
                    onDismissDrag?.invoke()
                } else {
                    resetDismissPreview()
                }
            }
        }
        return true
    }

    private fun resetDismissPreview() {
        dismissOffsetY = 0f
        if (translationY != 0f || alpha != 1f) {
            animate().translationY(0f).alpha(1f).setDuration(150).start()
        }
    }

    private fun dismissThresholdPx(): Float {
        return 110f * resources.displayMetrics.density
    }

    private fun clampTranslation() {
        val d = drawable ?: return
        val rect = RectF(0f, 0f, d.intrinsicWidth.toFloat(), d.intrinsicHeight.toFloat())
        drawMatrix.mapRect(rect)

        val viewW = width.toFloat()
        val viewH = height.toFloat()
        if (viewW <= 0f || viewH <= 0f) return

        val fixX = when {
            rect.width() <= viewW -> (viewW - rect.width()) / 2f - rect.left
            rect.left > 0f -> -rect.left
            rect.right < viewW -> viewW - rect.right
            else -> 0f
        }
        val fixY = when {
            rect.height() <= viewH -> (viewH - rect.height()) / 2f - rect.top
            rect.top > 0f -> -rect.top
            rect.bottom < viewH -> viewH - rect.bottom
            else -> 0f
        }
        if (fixX != 0f || fixY != 0f) {
            drawMatrix.postTranslate(fixX, fixY)
        }
        // Keep currentScale accurate against baseScale.
        drawMatrix.getValues(matrixValues)
        if (baseScale > 0f) {
            currentScale = (matrixValues[Matrix.MSCALE_X] / baseScale).coerceIn(MIN_SCALE, MAX_SCALE)
        }
    }

    companion object {
        private const val MIN_SCALE = 1f
        private const val DOUBLE_TAP_SCALE = 2.5f
        private const val MAX_SCALE = 5f
    }
}
