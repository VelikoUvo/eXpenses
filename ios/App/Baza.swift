import Foundation
import SQLite3

/// Baza računa (isti raspored kao na Androidu): racuni + kv. Logika (spajanje, pretraga) je u ios.js;
/// ovde se samo trajno čuva ono što JS pošalje.
final class Baza {
    private var db: OpaquePointer?
    private let TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    init() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let path = dir.appendingPathComponent("racuni.db").path
        if sqlite3_open(path, &db) != SQLITE_OK { NSLog("Baza: ne mogu da otvorim \(path)") }
        exec("PRAGMA journal_mode=WAL")
        exec("""
            CREATE TABLE IF NOT EXISTS racuni (
              id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, journal TEXT, meta TEXT, created INTEGER, updated INTEGER)
            """)
        exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)")
    }

    @discardableResult
    private func exec(_ sql: String) -> Bool {
        var err: UnsafeMutablePointer<CChar>?
        let ok = sqlite3_exec(db, sql, nil, nil, &err) == SQLITE_OK
        if !ok, let e = err { NSLog("Baza: \(String(cString: e))"); sqlite3_free(e) }
        return ok
    }

    private func text(_ st: OpaquePointer?, _ i: Int32) -> String {
        guard let c = sqlite3_column_text(st, i) else { return "" }
        return String(cString: c)
    }

    /// Cela baza za JS: {"rows":[{id,url,journal,meta,created}], "kv":{k:v}}
    func sveKaoJson() -> String {
        var rows: [[String: Any]] = []
        var st: OpaquePointer?
        if sqlite3_prepare_v2(db, "SELECT id,url,journal,meta,created FROM racuni", -1, &st, nil) == SQLITE_OK {
            while sqlite3_step(st) == SQLITE_ROW {
                rows.append(["id": sqlite3_column_int64(st, 0), "url": text(st, 1), "journal": text(st, 2),
                             "meta": text(st, 3).isEmpty ? "{}" : text(st, 3), "created": sqlite3_column_int64(st, 4)])
            }
        }
        sqlite3_finalize(st)
        var kv: [String: String] = [:]
        if sqlite3_prepare_v2(db, "SELECT k,v FROM kv", -1, &st, nil) == SQLITE_OK {
            while sqlite3_step(st) == SQLITE_ROW { kv[text(st, 0)] = text(st, 1) }
        }
        sqlite3_finalize(st)
        let data = (try? JSONSerialization.data(withJSONObject: ["rows": rows, "kv": kv])) ?? Data("{}".utf8)
        return String(data: data, encoding: .utf8) ?? "{}"
    }

    func kvGet(_ k: String) -> String {
        var st: OpaquePointer?
        var v = ""
        if sqlite3_prepare_v2(db, "SELECT v FROM kv WHERE k=?", -1, &st, nil) == SQLITE_OK {
            sqlite3_bind_text(st, 1, k, -1, TRANSIENT)
            if sqlite3_step(st) == SQLITE_ROW { v = text(st, 0) }
        }
        sqlite3_finalize(st)
        return v
    }

    func put(_ r: [String: Any]) {
        guard let id = (r["id"] as? NSNumber)?.int64Value, let url = r["url"] as? String else { return }
        var st: OpaquePointer?
        // isti url sa drugim id-jem ne sme da ostane (JS je jedini izvor id-jeva)
        if sqlite3_prepare_v2(db, "DELETE FROM racuni WHERE url=? AND id<>?", -1, &st, nil) == SQLITE_OK {
            sqlite3_bind_text(st, 1, url, -1, TRANSIENT); sqlite3_bind_int64(st, 2, id); sqlite3_step(st)
        }
        sqlite3_finalize(st)
        let sql = "INSERT OR REPLACE INTO racuni (id,url,journal,meta,created,updated) VALUES (?,?,?,?,?,?)"
        if sqlite3_prepare_v2(db, sql, -1, &st, nil) == SQLITE_OK {
            sqlite3_bind_int64(st, 1, id)
            sqlite3_bind_text(st, 2, url, -1, TRANSIENT)
            sqlite3_bind_text(st, 3, (r["journal"] as? String) ?? "", -1, TRANSIENT)
            sqlite3_bind_text(st, 4, (r["meta"] as? String) ?? "{}", -1, TRANSIENT)
            sqlite3_bind_int64(st, 5, (r["created"] as? NSNumber)?.int64Value ?? Int64(Date().timeIntervalSince1970 * 1000))
            sqlite3_bind_int64(st, 6, Int64(Date().timeIntervalSince1970 * 1000))
            if sqlite3_step(st) != SQLITE_DONE { NSLog("Baza put: \(String(cString: sqlite3_errmsg(db)))") }
        }
        sqlite3_finalize(st)
    }

    func delete(_ id: Int64) {
        var st: OpaquePointer?
        if sqlite3_prepare_v2(db, "DELETE FROM racuni WHERE id=?", -1, &st, nil) == SQLITE_OK {
            sqlite3_bind_int64(st, 1, id); sqlite3_step(st)
        }
        sqlite3_finalize(st)
    }

    func kvSet(_ k: String, _ v: String) {
        var st: OpaquePointer?
        if sqlite3_prepare_v2(db, "INSERT OR REPLACE INTO kv (k,v) VALUES (?,?)", -1, &st, nil) == SQLITE_OK {
            sqlite3_bind_text(st, 1, k, -1, TRANSIENT); sqlite3_bind_text(st, 2, v, -1, TRANSIENT); sqlite3_step(st)
        }
        sqlite3_finalize(st)
    }

    /// Posle vraćanja iz bekapa: svi promenjeni računi i ceo kv u jednoj transakciji.
    func bulk(rows: [[String: Any]], kv: [String: Any]) {
        exec("BEGIN")
        rows.forEach { put($0) }
        for (k, v) in kv { if let s = v as? String { kvSet(k, s) } }
        exec("COMMIT")
    }
}
