#!/bin/bash
set -e
SDK=${SDK:-$HOME/android-sdk}            # aapt2, android-36.jar, dx.jar, uber-apk-signer.jar
if [ -d "$HOME/jdk-17/bin" ]; then export PATH="$HOME/jdk-17/bin:$PATH"; fi   # JDK 17 bez sudo-a
AJ=$SDK/android-36.jar
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/res build/classes build/gen
$SDK/aapt2 compile --dir res -o build/res/res.zip
$SDK/aapt2 link -o build/base.apk -I $AJ --manifest AndroidManifest.xml -A assets \
   --java build/gen --min-sdk-version 26 --target-sdk-version 36 --version-code 88 --version-name 5.50 build/res/res.zip
javac -nowarn --release 8 -encoding UTF-8 -cp $AJ:libs/jsch.jar -d build/classes $(find src build/gen -name '*.java') 2> build/javac.log || { grep -v JAVA_TOOL build/javac.log; echo 'JAVAC FAILED'; exit 1; }
java -cp $SDK/dx.jar com.android.dx.command.Main --dex --min-sdk-version=26 --output=build/classes.dex build/classes libs/jsch.jar 2>&1 | grep -v JAVA_TOOL || true
cp build/base.apk build/unsigned.apk
(cd build && zip -q -j unsigned.apk classes.dex)
[ -f potpis.env ] && . ./potpis.env   # lozinke ključeva (samo lokalno, nije u git-u)
KS=${KS:-release.jks}; : "${KSPASS:?nema KSPASS (android/potpis.env)}"
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass "$KSPASS" -keypass "$KSPASS" -alias racuni \
   -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Fiskalni racuni, C=RS" 2>&1 | grep -v JAVA_TOOL
java -jar $SDK/uber-apk-signer.jar -a build/unsigned.apk -o build/out --ks "$KS" --ksAlias racuni \
   --ksPass "$KSPASS" --ksKeyPass "$KSPASS" 2>&1 | grep -E "VERIFY|signature|ERROR|zipalign|SUCCESS|FAIL" | head -20
cp build/out/*aligned-signed.apk FiskalniRacuni.apk
ls -la FiskalniRacuni.apk
