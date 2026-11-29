# Pause10 — Pause, Remember Why, Do Instead

> A calm, non-adversarial micro-contract app to replace impulse short form video scrolling with intentional actions derived from first principles.

## The Behavioral Philosophy
1. **The Micro-Contract:** Never promise not to scroll in the future. You only promise to open this app for 10 seconds first.
2. **First Principles:** The 10-second countdown gives System 2 a moment to wake up, presenting your personal "Why" (*"5 minutes becomes 2 hours"*).
3. **Frictionless Substitution:** Curated alternatives from your personal note with 1-tap deep links or built-in tools.
4. **No Shaming:** If you choose to scroll anyway, pick a 5/10/15 min timebox. A local notification checks in afterwards, feeding your honest reflection into future pause screens.

---

## What's Included

### Seeded Alternatives (From your note)
- **Study:** Language Practice, Flashcards (Anki), Brain Training
- **Read:** Saved Articles, Daily News, Read a Book
- **Work:** Quick Inbox Triage, To-Do List, DIY & Home Projects Checklist
- **Other:** Breathing Reset (3-min mindful breather), Step Outside (10-min walk), Look Out the Window (2-min open awareness visual)

### Built-in Micro-Tools
- **DIY & Home Projects:** Built-in checklist with 1-tap starter chips (*Tighten loose hinge, Oil squeaky door, Clear one surface, Sort tool drawer, Measure space, Bleed radiators*) and effort tags (`5 min`, `15 min`, `Weekend`).
- **Mindful Timer:** In-app audio/haptic timers for Breathing Reset, Step Outside, and Look Out the Window.

---

## Running the App

### Requirements
- Node.js 22+
- [Expo Go](https://expo.dev/client) app installed on your Android device (from Google Play Store)

### Development
```bash
# 1. Install dependencies
npm install

# 2. Start Expo Metro bundler
npx expo start

# 3. Press 'a' for Android emulator, or scan the QR code from the Expo Go app on your phone!
```

### Automatic Interception (Android & iOS)
- **Android Muscle Memory:** Move short form video apps off your dock or home screen, and place **Pause10** in that exact position. Alternatively, use MacroDroid/Tasker with trigger "App Opened: TikTok / Instagram / YouTube" → Action "Open URL: `pause10://pause`".
- **iOS Shortcuts:** Create a Personal Automation: When short form video (e.g. TikTok, Reels, Shorts, etc.) opens → Open URL `pause10://pause`.
