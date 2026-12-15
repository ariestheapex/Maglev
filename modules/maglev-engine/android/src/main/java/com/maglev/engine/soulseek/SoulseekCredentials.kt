package com.maglev.engine.soulseek

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray

/** Explicit opt-in only. Ciphertext is excluded from Android automatic backup. */
internal class SoulseekCredentials(private val context: Context) {
    private val alias = "kitsura.soulseek.credentials.v1"
    private val file = java.io.File(context.noBackupFilesDir, "soulseek-credentials-v1")
    private fun store(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private fun key(create: Boolean): SecretKey {
        val existing = store().getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        check(create) { "Saved credentials unavailable" }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        }.generateKey()
    }
    fun save(username: String, password: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(true))
        val plain = JSONArray().put(username).put(password).toString().toByteArray(Charsets.UTF_8)
        try {
            val encrypted = cipher.doFinal(plain)
            val atomic = android.util.AtomicFile(file)
            val stream = atomic.startWrite()
            try {
                stream.write((Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + "\n" +
                    Base64.encodeToString(encrypted, Base64.NO_WRAP)).toByteArray(Charsets.UTF_8))
                atomic.finishWrite(stream)
            } catch (e: Exception) { atomic.failWrite(stream); throw e }
        } finally { plain.fill(0) }
    }
    fun load(): Pair<String, String> {
        val lines = android.util.AtomicFile(file).readFully().toString(Charsets.UTF_8).split('\n')
        check(lines.size == 2)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, Base64.decode(lines[0], Base64.NO_WRAP)))
        val plain = cipher.doFinal(Base64.decode(lines[1], Base64.NO_WRAP))
        try { val data = JSONArray(plain.toString(Charsets.UTF_8)); return data.getString(0) to data.getString(1) }
        finally { plain.fill(0) }
    }
    fun exists(): Boolean = file.isFile
    fun forget() {
        store().deleteEntry(alias)
        android.util.AtomicFile(file).delete()
        check(!file.exists())
    }
}
