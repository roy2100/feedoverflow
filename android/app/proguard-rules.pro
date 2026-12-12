# Keep WebView @JavascriptInterface methods and the bridge class intact under R8
-keepattributes JavascriptInterface, *Annotation*

-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

-keep class com.feedoverflow.app.NativeBridge {
    <methods>;
}
