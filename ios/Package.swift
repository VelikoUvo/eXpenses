// swift-tools-version: 6.0
// Pravljenje na Linuxu sa xtool-om (`xtool dev build`) — vidi UPUTSTVO.md i xtool.yml.
// Na GitHub-ovom Mac-u se i dalje koristi project.yml (XcodeGen).

import PackageDescription

let package = Package(
    name: "eXpenses",
    platforms: [.iOS(.v15)],
    products: [
        // xtool: tačno jedna library = aplikacija
        .library(name: "eXpenses", targets: ["eXpenses"]),
    ],
    targets: [
        .target(
            name: "eXpenses",
            path: "App",
            exclude: ["Assets.xcassets"],
            swiftSettings: [.swiftLanguageMode(.v5)],
            linkerSettings: [.linkedLibrary("sqlite3")]
        ),
    ]
)
