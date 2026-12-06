#!/bin/bash
# Pravi Android App Bundle (.aab) za Google Play → android/eXpenses.aab
# Potpisuje se KLJUČEM ZA OTPREMANJE (podrazumevano javni.jks); aplikaciju za korisnike potpisuje Google (Play App Signing).
set -e
SDK=${SDK:-$HOME/android-sdk}            # aapt2, android-36.jar, bundletool.jar
if [ -d "$HOME/jdk-17/bin" ]; then export PATH="$HOME/jdk-17/bin:$PATH"; fi
cd "$(dirname "$0")"
AJ=$SDK/android-36.jar
VC=$(grep -o 'versionCode="[0-9]*"' AndroidManifest.xml | grep -o '[0-9]*')
VN=$(grep -o 'versionName="[^"]*"' AndroidManifest.xml | sed 's/.*="\(.*\)"/\1/')

# 1) isto kao build.sh: resursi + Java → classes.dex (i APK za telefon usput)
./build.sh > /dev/null

# 2) resursi u „proto“ formatu koji traži bundletool
rm -rf build/aab && mkdir -p build/aab/base
$SDK/aapt2 link --proto-format -o build/aab/proto.apk -I $AJ --manifest AndroidManifest.xml -A assets \
   --min-sdk-version 26 --target-sdk-version 36 --version-code $VC --version-name $VN build/res/res.zip
(cd build/aab/base && unzip -q ../proto.apk && mkdir -p manifest dex && mv AndroidManifest.xml manifest/ && cp ../../classes.dex dex/)
(cd build/aab/base && zip -q -r -D ../base.zip .)

# 3) bundle + potpis ključem za otpremanje
java -jar $SDK/bundletool.jar build-bundle --modules=build/aab/base.zip --output=build/aab/unsigned.aab 2>&1 | grep -v JAVA_TOOL || true
[ -f potpis.env ] && . ./potpis.env   # lozinke ključeva (samo lokalno, nije u git-u)
UK=${UK:-javni.jks}; : "${UKPASS:?nema UKPASS (android/potpis.env)}"; UKALIAS=${UKALIAS:-racuni}
cp build/aab/unsigned.aab eXpenses.aab
jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$UK" -storepass "$UKPASS" -keypass "$UKPASS" eXpenses.aab "$UKALIAS" 2>&1 | grep -v JAVA_TOOL
jarsigner -verify eXpenses.aab 2>&1 | grep -v JAVA_TOOL | head -1
echo "eXpenses.aab: verzija $VN ($VC), $(du -h eXpenses.aab | cut -f1)"
