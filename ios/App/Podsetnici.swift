import Foundation
import UserNotifications

/// Lokalna obaveštenja: garancije, budžet, ponavljajući troškovi. Spisak šalje JS (setReminders):
/// [{id, at (ms), title, text}] i on zamenjuje prethodni. iPhone pamti najviše 64 zakazana obaveštenja.
enum Podsetnici {
    private static let PREFIKS = "eXp-"

    static func traziDozvolu() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }

    static func zakazi(json: String) {
        guard let d = json.data(using: .utf8), let a = (try? JSONSerialization.jsonObject(with: d)) as? [[String: Any]] else { return }
        let c = UNUserNotificationCenter.current()
        c.getPendingNotificationRequests { stari in
            c.removePendingNotificationRequests(withIdentifiers: stari.map { $0.identifier }.filter { $0.hasPrefix(Podsetnici.PREFIKS) })
            let sad = Date().timeIntervalSince1970 * 1000
            let buduci = a.compactMap { o -> (String, Double, String, String)? in
                guard let at = (o["at"] as? NSNumber)?.doubleValue else { return nil }
                return ("\(o["id"] ?? "")", at, (o["title"] as? String) ?? "", (o["text"] as? String) ?? "")
            }.sorted { $0.1 < $1.1 }
            for (id, at, naslov, tekst) in buduci.prefix(60) {
                let s = UNMutableNotificationContent()
                s.title = naslov; s.body = tekst; s.sound = .default
                let za = max(5, (at - sad) / 1000)   // već prošlo → za 5 s (kao na Androidu: prikaže se odmah)
                let t = UNTimeIntervalNotificationTrigger(timeInterval: za, repeats: false)
                c.add(UNNotificationRequest(identifier: Podsetnici.PREFIKS + id, content: s, trigger: t))
            }
        }
    }

    static func odmah(id: String, naslov: String, tekst: String) {
        let s = UNMutableNotificationContent()
        s.title = naslov; s.body = tekst; s.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "odmah-" + id, content: s, trigger: nil))
    }
}
