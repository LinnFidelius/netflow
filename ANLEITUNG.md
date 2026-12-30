# Netflow

Zeigt, welche Geräte im Heimnetz wann mit wem im Internet sprechen und wie viel sie dabei übertragen.

## Aufbau
1. Das Gateway (UDM SE) schickt NetFlow (IPFIX, Port 2055) an Akvorado auf der NAS. Akvorado ergänzt Anbieter und Land und speichert in ClickHouse.
2. Diese App liest ClickHouse (Port 8123, Benutzer `netflow`, nur lesen) und UniFi (API-Schlüssel, nur lesen) für Namen, Netze und Live-Raten.
3. Eigene Daten der App (`data/`): Konto, Einstellungen, eigene Gerätenamen. Zugangsdaten sind verschlüsselt.

## Einrichten
1. NAS: `nas/akvorado-zugang.sh` ausführen. Es sichert die Datenbank mit Passwörtern und gibt das Passwort für die App aus.
2. App: `docker compose up -d --build`, danach Passwort setzen (siehe unten).
3. In der App unter Mehr › Verbindungen das Datenbank-Passwort und den UniFi-API-Schlüssel eintragen.

## Hilfe bei Problemen
1. Passwort vergessen: `docker exec -it netflow node server/konto.js passwort Linn`
2. Keine neuen Daten: auf der NAS im Container Manager das Projekt `akvorado` prüfen.

## Grenzen
1. Verkehr zwischen eigenen Netzen meldet das Gateway nicht.
2. Domains fehlen noch, NetFlow enthält nur IP-Adressen.
3. Gerätenamen hängen an der aktuellen IP-Adresse. Wechselt eine Adresse das Gerät, erscheinen ältere Daten unter dem neuen Namen.
