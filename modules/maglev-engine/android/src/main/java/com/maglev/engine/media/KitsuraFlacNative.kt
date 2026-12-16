package com.maglev.engine.media

object KitsuraFlacNative {
    init {
        System.loadLibrary("maglev_core")
    }

    @JvmStatic
    external fun edit(path: String, fields: String): String?
}
