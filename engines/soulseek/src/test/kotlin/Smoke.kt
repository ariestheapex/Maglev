import com.aetheraesthetics.kitsura.soulseek.SearchResults
import dev.sonora.protocol.peer.*
fun main() {
    val results = SearchResults(2)
    val f = SharedFile("album\\track.FLAC", 100, FileAttributes(bitrateKbps=900, bitDepth=24))
    val r = SearchResponse("peer", 1, listOf(f,f), true, 0, 0, listOf(SharedFile("private.mp3", 1, FileAttributes())))
    results.accept(r)
    check(results.snapshot().size == 1)
    check(results.snapshot().single().format == "flac")
    check(results.snapshot().single().bitDepth == 24L)
    results.accept(r.copy(username="other")); results.accept(r.copy(username="third"))
    check(results.snapshot().size == 2)
    val folders = listOf(SharedFolder("album", listOf(f.copy(filename="track.FLAC"))))
    check(SharedFileListResponse.decodePublic(SharedFileListResponse.encode(folders)) == folders)
    check(runCatching { SharedFileListResponse.decodePublic(byteArrayOf(1,2,3)) }.isFailure)
    println("Soulseek metadata and deduplication smoke checks passed")
}
