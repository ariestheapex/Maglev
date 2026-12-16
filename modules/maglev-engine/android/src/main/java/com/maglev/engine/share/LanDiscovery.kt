package com.maglev.engine.share

import android.content.Context
import android.net.wifi.WifiManager
import java.net.*
import org.json.JSONArray
import org.json.JSONObject

internal object LanDiscovery {
    fun addresses(): List<String> = java.util.Collections.list(NetworkInterface.getNetworkInterfaces())
        .filter { it.isUp && !it.isLoopback }
        .flatMap { java.util.Collections.list(it.inetAddresses) }
        .filterIsInstance<Inet4Address>()
        .mapNotNull { runCatching { LanAddress.host(it.hostAddress ?: "") }.getOrNull() }
        .distinct()
    fun listen(context: Context): String {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        val lock = wifi.createMulticastLock("kitsura-discovery").apply { setReferenceCounted(false) }
        val results = linkedMapOf<String,JSONObject>()
        lock.acquire()
        try {
            MulticastSocket(null).use { socket ->
                socket.reuseAddress = true
                socket.bind(InetSocketAddress(53317)); socket.soTimeout = 300
                val group = InetAddress.getByName("224.0.0.167")
                socket.joinGroup(group)
                val deadline = System.nanoTime() + 6_000_000_000L
                val buf = ByteArray(8192)
                val own = addresses()
                while (System.nanoTime() < deadline && results.size < 64) {
                    val p = DatagramPacket(buf,buf.size)
                    try { socket.receive(p) } catch (_: SocketTimeoutException) { continue }
                    runCatching {
                        val host = LanAddress.host(p.address.hostAddress ?: "")
                        if(host in own) return@runCatching
                        val j=JSONObject(String(p.data,p.offset,p.length,Charsets.UTF_8))
                        require(j.optString("protocol")=="https" && j.optString("version").startsWith("2."))
                        val port=j.getInt("port"); require(port in 1..65535)
                        val alias=j.getString("alias").take(80).filterNot { it.isISOControl() }
                        val fingerprint=LanAddress.pin(j.getString("fingerprint"))
                        results["$host:$port"]=JSONObject().put("address",host).put("port",port).put("alias",alias).put("fingerprint",fingerprint)
                    }
                }
            }
        } finally { lock.release() }
        return JSONArray(results.values.toList()).toString()
    }
    fun announce(info:JSONObject, host:String) {
        runCatching {
            val bytes=JSONObject(info.toString()).put("announce",true).toString().toByteArray(Charsets.UTF_8)
            MulticastSocket().use { socket ->
                socket.timeToLive=1
                socket.networkInterface=NetworkInterface.getByInetAddress(InetAddress.getByName(host))
                socket.send(DatagramPacket(bytes,bytes.size,InetAddress.getByName("224.0.0.167"),53317))
            }
        }
    }
}
