# 📓 Math Notebook — AI-Powered Study Companion

Write math on your screen (or phone), and an AI watches your steps in real-time — telling you if you're on track, flagging mistakes, and offering hints.

---

## Step 1: Install Node.js

You need **Node.js v18 or higher** installed on your laptop.

1. Go to [https://nodejs.org](https://nodejs.org)
2. Download the **LTS** version
3. Run the installer (click Next through everything)
4. Verify it worked by opening a terminal and typing:
   ```
   node --version
   ```
   You should see something like `v18.x.x` or higher.

---

## Step 2: Get a Gemini API Key

The AI features are powered by Google's Gemini. You need a free API key.

1. Go to [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey)
2. Sign in with your Google account
3. Click **"Create API Key"**
4. Copy the key (it looks like `AIzaSy...`)

---

## Step 3: Set Up the Project

1. Open a terminal in the `math notebook` folder:
   - **Windows:** Right-click inside the folder → "Open in Terminal"
   - Or press `Win + R`, type `cmd`, then `cd` to the folder path

2. Install the required packages:
   ```
   npm install
   ```
   This downloads Express, WebSocket, and dotenv into the `node_modules` folder. Takes about 10–30 seconds.

3. Set up your API key:
   ```
   cp .env.example .env
   ```
   > **Windows users:** If `cp` doesn't work, simply copy the `.env.example` file and rename the copy to `.env`

4. Open the `.env` file and replace `your_api_key_here` with your actual Gemini API key:
   ```
   GEMINI_API_KEY=paste_your_real_key_here
   PORT=3000
   ```
   > ⚠️ **Important:** The `.env` file contains your secret key. It is already in `.gitignore` so it will never be uploaded to GitHub.

---

## Step 4: Start the Server

Run this command in the terminal:
```
npm start
```

You'll see a box like this:
```
  ╔══════════════════════════════════════════════╗
  ║   📓  Math Notebook + AI Monitor  📓        ║
  ╠══════════════════════════════════════════════╣
  ║  Local:   http://localhost:3000              ║
  ║  Network: http://192.168.x.x:3000           ║
  ╚══════════════════════════════════════════════╝
```

**The server is now running.** Keep this terminal open — closing it stops the server.

---

## Step 5: Choose Your Mode

Open your browser and go to **http://localhost:3000**. You'll see the landing page with two options:

### Option A: Laptop Only Mode (Standalone)

Best if you're working directly on a laptop with a touchpad or touchscreen.

1. Click **"Standalone Laptop Mode"** on the landing page
2. You'll see a split-screen:
   - **Top half** = The paper (your full notebook page with ruled lines)
   - **Bottom half** = The writing zone (magnified area where you draw)
3. Start writing! (See "How to Use" below)

### Option B: Mobile + Laptop Mode (Split Screen)

Best if you want to use your phone as a drawing tablet and your laptop as the AI dashboard.

1. **On your laptop:**
   - Go to `http://localhost:3000`
   - Click **"Generate Session Code"**
   - A 4-letter code appears (e.g., `LPFG`)
   - The laptop now shows the AI Monitor dashboard

2. **On your phone:**
   - Connect your phone to the **same Wi-Fi** as your laptop
   - Open your phone's browser
   - Type the **Network URL** — here's how to find it:

     **Method 1 (easiest):** Look at the terminal where you ran `npm start`. The Network IP is printed right there:
     ```
     ║  Network: http://192.168.x.x:3000        ║
     ```
     Type that exact URL into your phone's browser.

     **Method 2 (manual):** If you can't find it in the terminal:
     - On your laptop, open **Settings → Network & Internet → Wi-Fi**
     - Click your connected Wi-Fi network → scroll down to **IPv4 address**
     - It will look like `192.168.1.5` or `10.0.0.12`
     - On your phone, type `http://that_ip:3000` (e.g., `http://192.168.1.5:3000`)

   - Tap **"Notebook"**
   - Enter the 4-letter code from your laptop and tap **"Connect"**

3. **Done!** Draw on your phone → AI analysis appears on your laptop in real-time.

---

## How to Use

### Drawing
| Action | How |
|---|---|
| Draw | Select `Pen` and write anywhere in the writing zone |
| Erase | Select `Eraser` and swipe over ink (ruled lines stay intact) |
| Change color | Tap the color circles (white, blue, red) |
| Undo | Tap the `Undo` button |
| Clear all | Tap the `Clear` button |

### Navigation (Laptop Mode)
| Action | How |
|---|---|
| Scroll writing zone right | Press the **Right Arrow** key on your keyboard |
| Scroll writing zone left | Press the **Left Arrow** key on your keyboard |
| Go to next line | Press **Ctrl** or **Enter** |
| Use scroll buttons | Tap the `<` or `>` buttons on screen |

### AI Features
| Feature | How | What it does |
|---|---|---|
| **Analyze** | Tap the blue `Analyze` button | Sends your handwriting to AI. It reads your math, checks each step, and tells you if it's correct or wrong. |
| **Auto-Analyze** | Write 3 lines | Automatically sends to AI after every 3 lines of writing. |
| **Hint** | Tap `Hint` on the monitor | AI gives you a gentle nudge without revealing the full answer. |
| **Alternate** | Tap `Alternate` on the monitor | AI suggests a completely different method to solve the same problem. |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm start` shows an error | Make sure you ran `npm install` first |
| AI says "503 Unavailable" | Gemini is temporarily overloaded. Wait a minute and try again. |
| Phone can't connect | Make sure both devices are on the **same Wi-Fi network**. Use the Network IP, not `localhost`. |
| Drawing feels offset | Do a hard refresh: **Ctrl + Shift + R** |
| Changes aren't showing | Hard refresh: **Ctrl + Shift + R** to clear browser cache |
| API key not working | Double-check your `.env` file has no extra spaces or quotes around the key |

---

## Project Structure

```
math notebook/
├── server.js            ← Main server (Express + WebSocket + Gemini API)
├── package.json         ← Dependencies: express, ws, dotenv
├── .env                 ← Your Gemini API key (secret, don't share)
├── README.md            ← This file
├── data/                ← Runtime storage (auto-created)
├── node_modules/        ← Installed packages (auto-created by npm install)
└── public/              ← All browser-facing files
    ├── index.html       ← Landing page (mode selection)
    ├── laptop.html      ← Standalone laptop mode
    ├── monitor.html     ← AI dashboard (laptop in split mode)
    ├── notebook.html    ← Phone drawing interface
    ├── error-log.html   ← Error log viewer
    ├── css/             ← Stylesheets
    │   ├── common.css
    │   ├── laptop.css
    │   ├── monitor.css
    │   ├── notebook.css
    │   └── error-log.css
    └── js/              ← JavaScript
        ├── laptop.js    ← Laptop drawing engine
        ├── monitor.js   ← AI dashboard logic
        ├── notebook.js  ← Phone drawing engine
        ├── ws-client.js ← Shared WebSocket helper
        └── error-log.js ← Error log logic
```

---

## Quick Start (TL;DR)

```bash
# 1. Clone the repo
git clone https://github.com/AvI-art-debug/math-notebook.git
cd math-notebook

# 2. Install packages
npm install

# 3. Copy the example env file and add your API key
cp .env.example .env
# Then open .env and replace your_api_key_here with your real key

# 4. Start the server
npm start

# 5. Open in browser
# → http://localhost:3000
```
