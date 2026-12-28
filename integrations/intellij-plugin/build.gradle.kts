plugins {
    java
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

version = "0.1.2"

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        // ダウンロードせず、手元のIDEに合わせてビルドする
        local(providers.gradleProperty("ideaHome"))
    }
}

intellijPlatform {
    instrumentCode = false
    buildSearchableOptions = false // 設定画面を持たない
    pluginConfiguration {
        ideaVersion {
            sinceBuild = "263"
            untilBuild = provider { null }
        }
    }
}

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
}
