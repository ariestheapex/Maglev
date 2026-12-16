package com.maglev.engine.archive

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KitsuraArchiveModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("KitsuraArchive")

        AsyncFunction("execute") {
            uri: String, name: String, format: String,
            operation: String, password: String ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            KitsuraArchiveStorage.execute(
                context, uri, name, format,
                operation, password
            ).toString()
        }

        AsyncFunction("compressSelection") { encoded: String, password: String ->
            val context = appContext.reactContext ?: error("Context unavailable")
            KitsuraArchiveStorage.compressSelection(context, encoded, password).toString()
        }

        AsyncFunction("cleanup") { jobId: String ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            KitsuraArchiveStorage.cleanup(context, jobId)
        }
    }
}
