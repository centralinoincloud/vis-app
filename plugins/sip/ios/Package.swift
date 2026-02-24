// swift-tools-version:5.3

import PackageDescription

let package = Package(
    name: "tauri-plugin-sip",
    platforms: [
        .macOS(.v10_13),
        .iOS(.v14),
    ],
    products: [
        .library(
            name: "tauri-plugin-sip",
            type: .static,
            targets: ["tauri-plugin-sip"]),
    ],
    dependencies: [
        .package(name: "Tauri", path: "../.tauri/tauri-api")
    ],
    targets: [
        .target(
            name: "tauri-plugin-sip",
            dependencies: [
                .byName(name: "Tauri")
            ],
            path: "Sources")
    ]
)
