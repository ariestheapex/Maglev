package com.maglev.engine.share

import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.Proxy
import java.net.URL
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.net.Socket
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.X509KeyManager
import javax.net.ssl.X509TrustManager
import org.json.JSONArray
import org.json.JSONObject

internal object LanAddress {
    fun host(raw: String): String {
        val s = raw.trim()
        require(s.matches(Regex("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))) { "Enter a private IPv4 address" }
        val a = s.split('.').map { it.toInt() }
        require(a.all { it in 0..255 } && (a[0] == 10 || a[0] == 192 && a[1] == 168 || a[0] == 172 && a[1] in 16..31)) { "Only private IPv4 receivers are supported" }
        return a.joinToString(".")
    }
    fun pin(raw: String): String = raw.trim().replace(":", "").lowercase(java.util.Locale.ROOT).also {
        require(it.matches(Regex("[0-9a-f]{64}"))) { "Enter the verified receiver SHA-256 certificate fingerprint" }
    }
}

class KitsuraLanModule : Module() {
    private val gate = Any()
    private var receiver: LanReceiver? = null
    private fun receiverTls(key: PrivateKey, cert: X509Certificate): SSLContext {
        val manager = object : X509KeyManager {
            override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? = null
            override fun chooseClientAlias(keyType: Array<out String>?, issuers: Array<out Principal>?, socket: Socket?): String? = null
            override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? = if (keyType == "RSA" || keyType == "RSASSA-PSS") arrayOf(alias) else null
            override fun chooseServerAlias(keyType: String?, issuers: Array<out Principal>?, socket: Socket?): String? = if (keyType == "RSA" || keyType == "RSASSA-PSS") alias else null
            override fun getCertificateChain(requested: String?): Array<X509Certificate>? = if (requested == alias) arrayOf(cert) else null
            override fun getPrivateKey(requested: String?): PrivateKey? = if (requested == alias) key else null
        }
        return SSLContext.getInstance("TLS").apply { init(arrayOf(manager), null, null) }
    }
    private fun startReceiver(raw: String): String {
        val context = appContext.reactContext ?: error("Context unavailable")
        val host = LanAddress.host(raw)
        require(host in LanDiscovery.addresses()) { "Address is not assigned to this device" }
        val previous = receiver
        if (previous != null) {
            val state = JSONObject(previous.snapshot()).getString("state")
            check(state !in setOf("complete", "listening", "receiving")) { "Finish or clear the previous session" }
            previous.stop()
        }
        val (key, cert) = identity()
        val info = JSONObject().put("alias", "Kitsura").put("version", "2.0").put("deviceModel", "Android")
            .put("deviceType", "mobile").put("fingerprint", fingerprint(cert)).put("port", 53317).put("protocol", "https").put("download", false)
        val next = LanReceiver(File(context.cacheDir, "kitsura-incoming"), host, info, receiverTls(key, cert))
        receiver = next
        next.start()
        LanDiscovery.announce(info, host)
        return next.snapshot()
    }
    private val alias = "kitsura-lan-client-v1"
    private val limit = 2L * 1024 * 1024 * 1024
    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }
    private fun fingerprint(cert: X509Certificate) = hex(MessageDigest.getInstance("SHA-256").digest(cert.encoded))

    private fun identity(): Pair<PrivateKey, X509Certificate> {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!store.containsAlias(alias)) {
            val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore")
            generator.initialize(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
                .setKeySize(2048).setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA384, KeyProperties.DIGEST_SHA512)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1, KeyProperties.SIGNATURE_PADDING_RSA_PSS).build())
            generator.generateKeyPair()
        }
        return (store.getKey(alias, null) as PrivateKey) to (store.getCertificate(alias) as X509Certificate)
    }

    private fun tls(key: PrivateKey, cert: X509Certificate, pin: String): SSLContext {
        val client = object : X509KeyManager {
            override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? = if (keyType == "RSA" || keyType == "RSASSA-PSS") arrayOf(alias) else null
            override fun chooseClientAlias(keyType: Array<out String>?, issuers: Array<out Principal>?, socket: Socket?): String? = if (keyType?.any { it == "RSA" || it == "RSASSA-PSS" } == true) alias else null
            override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? = null
            override fun chooseServerAlias(keyType: String?, issuers: Array<out Principal>?, socket: Socket?): String? = null
            override fun getCertificateChain(requested: String?): Array<X509Certificate>? = if (requested == alias) arrayOf(cert) else null
            override fun getPrivateKey(requested: String?): PrivateKey? = if (requested == alias) key else null
        }
        val trust = object : X509TrustManager {
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) { throw CertificateException("Not a server") }
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                val peer = chain?.firstOrNull() ?: throw CertificateException("No receiver certificate")
                peer.checkValidity()
                if (fingerprint(peer) != pin) throw CertificateException("Receiver certificate changed or fingerprint is incorrect")
            }
        }
        return SSLContext.getInstance("TLS").apply { init(arrayOf(client), arrayOf(trust), null) }
    }

    private fun call(tls: SSLContext, pin: String, base: String, path: String, payload: ByteArray? = null, file: File? = null): Pair<Int, String> {
        val conn = URL(base + path).openConnection(Proxy.NO_PROXY) as HttpsURLConnection
        try {
            conn.sslSocketFactory = tls.socketFactory
            // The trust manager requires the exact independently verified leaf certificate.
            // This permits self-signed LocalSend certificates without IP subjectAltName.
            conn.hostnameVerifier = javax.net.ssl.HostnameVerifier { _, session ->
                runCatching { fingerprint(session.peerCertificates.first() as X509Certificate) == pin }.getOrDefault(false)
            }
            conn.connectTimeout = 10000
            conn.readTimeout = 120000
            conn.instanceFollowRedirects = false
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", if (file == null) "application/json" else "application/octet-stream")
            conn.setFixedLengthStreamingMode(file?.length() ?: (payload?.size ?: 0).toLong())
            conn.outputStream.use { out ->
                if (file != null) file.inputStream().use { it.copyTo(out, 65536) }
                else if (payload != null) out.write(payload)
            }
            val code = conn.responseCode
            val text = if (code == 200) conn.inputStream.use { input ->
                val bytes = java.io.ByteArrayOutputStream()
                val buf = ByteArray(8192)
                while (true) { val n = input.read(buf); if (n < 0) break; check(bytes.size() + n <= 1024 * 1024); bytes.write(buf, 0, n) }
                bytes.toString("UTF-8")
            } else ""
            return code to text
        } finally { conn.disconnect() }
    }
    private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")

    private fun send(address: String, port: Int, expected: String, receiverPin: String, encoded: String): String {
        val context = appContext.reactContext ?: error("Context unavailable")
        val host = LanAddress.host(address)
        require(port in 1..65535)
        val pin = LanAddress.pin(expected)
        require(receiverPin.isEmpty() || receiverPin.matches(Regex("[0-9]{1,12}")))
        val entries = JSONArray(encoded)
        require(entries.length() in 1..100)
        val (key, cert) = identity()
        val tls = tls(key, cert, pin)
        val base = "https://$host:$port/api/localsend/v2"
        val root = File(context.cacheDir, "kitsura-lan"); check(root.isDirectory || root.mkdirs())
        val job = File(root, UUID.randomUUID().toString()); check(job.mkdir())
        var session: String? = null
        var sent = 0
        try {
            val files = JSONObject()
            val staged = linkedMapOf<String, File>()
            var remaining = limit
            for (i in 0 until entries.length()) {
                val item = entries.getJSONObject(i)
                val name = item.getString("name")
                require(name.isNotBlank() && name.length <= 255 && name != "." && name != ".." && name.none { it.isISOControl() || it == '/' || it == '\\' })
                val uri = Uri.parse(item.getString("uri")); require(uri.scheme in setOf("content", "file"))
                val id = UUID.randomUUID().toString()
                val file = File(job, id); check(file.createNewFile())
                val hash = MessageDigest.getInstance("SHA-256")
                context.contentResolver.openInputStream(uri)?.use { input ->
                    file.outputStream().use { out ->
                        val buf = ByteArray(65536)
                        while (true) { val n = input.read(buf); if (n < 0) break; require(n.toLong() <= remaining) { "Transfer exceeds 2 GiB" }; remaining -= n; hash.update(buf, 0, n); out.write(buf, 0, n) }
                    }
                } ?: error("Cannot read selected file")
                files.put(id, JSONObject().put("id", id).put("fileName", name).put("size", file.length())
                    .put("fileType", context.contentResolver.getType(uri) ?: "application/octet-stream").put("sha256", hex(hash.digest())))
                staged[id] = file
            }
            val info = JSONObject().put("alias", "Kitsura").put("version", "2.0").put("deviceModel", "Android")
                .put("deviceType", "mobile").put("fingerprint", fingerprint(cert)).put("port", 53317).put("protocol", "https").put("download", false)
            val request = JSONObject().put("info", info).put("files", files).toString().toByteArray(Charsets.UTF_8)
            val (code, body) = call(tls, pin, base, "/prepare-upload" + if (receiverPin.isEmpty()) "" else "?pin=" + enc(receiverPin), request)
            check(code == 200) { when (code) { 401 -> "Receiver PIN required or invalid"; 403 -> "Receiver rejected transfer"; 204 -> "Receiver did not request files"; else -> "Receiver returned HTTP $code" } }
            val answer = JSONObject(body)
            val sessionId = answer.getString("sessionId"); require(sessionId.isNotBlank() && sessionId.length <= 512); session = sessionId
            val accepted = answer.getJSONObject("files")
            check(accepted.length() > 0) { "Receiver accepted no files" }
            val ids = accepted.keys().asSequence().toList()
            require(ids.all { staged.containsKey(it) }) { "Invalid receiver file ID" }
            for (id in ids) {
                val token = accepted.getString(id); require(token.isNotBlank() && token.length <= 512)
                val path = "/upload?sessionId=${enc(sessionId)}&fileId=${enc(id)}&token=${enc(token)}"
                val result = call(tls, pin, base, path, file = staged.getValue(id))
                check(result.first in 200..299) { "Upload failed (HTTP ${result.first})" }
                sent++
            }
            session = null
            return JSONObject().put("sent", sent).put("requested", entries.length()).toString()
        } catch (e: Exception) {
            session?.let { id -> runCatching { call(tls, pin, base, "/cancel?sessionId=" + enc(id)) } }
            // Do not expose URLs, session tokens, PINs or source paths to JS error logs.
            throw IllegalStateException("LAN transfer stopped after $sent confirmed upload(s). Check receiver approval, certificate and network.")
        } finally { job.deleteRecursively() }
    }

    override fun definition() = ModuleDefinition {
        Name("KitsuraLan")
        AsyncFunction("localAddresses") { LanDiscovery.addresses() }
        AsyncFunction("discover") {
            LanDiscovery.listen(appContext.reactContext ?: error("Context unavailable"))
        }
        AsyncFunction("receiveStart") { host: String -> synchronized(gate) { startReceiver(host) } }
        AsyncFunction("receiveStatus") { synchronized(gate) { receiver?.snapshot() ?: "{\"state\":\"idle\"}" } }
        AsyncFunction("receiveStop") { synchronized(gate) { receiver?.stop(); true } }
        AsyncFunction("receiveClear") { synchronized(gate) { val old=checkNotNull(receiver); check(old.clear()); receiver=null; true } }
        OnDestroy { synchronized(gate) { receiver?.stop() } }
        AsyncFunction("send") { address: String, port: Int, fingerprint: String, pin: String, files: String ->
            synchronized(gate) { send(address, port, fingerprint, pin, files) }
        }
    }
}
