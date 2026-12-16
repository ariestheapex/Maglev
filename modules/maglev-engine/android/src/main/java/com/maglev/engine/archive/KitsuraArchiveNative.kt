package com.maglev.engine.archive

internal object KitsuraArchiveNative {
    init {
        System.loadLibrary("maglev_core")
    }

    @JvmStatic
    external fun execute(request: String): String?
}
