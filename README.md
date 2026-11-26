[![Abhijit Zende, Lead AI Engineer: 3D interactive portfolio website](public/og-image.jpg)](https://abhijitzende.com)

# 🚀 3D Interactive Portfolio Website with an AI RAG Chatbot

A **3D developer portfolio** built with **React, Vite, Three.js, Spline, GSAP, Framer Motion and Tailwind CSS**. It has a scrollytelling hero, an interactive 3D skills keyboard, a space theme, and my own **AI assistant**: a rate-limited **RAG chatbot** powered by Google Gemini that answers questions about my work and cites its sources.

### 🌐 Live website: [abhijitzende.com](https://abhijitzende.com)

### 🤖 Chat with my AI assistant: [aichat.abhijitzende.com](https://aichat.abhijitzende.com)

⭐ **If you like it, please star the repo. It helps other developers find it.**

![Tour of the 3D portfolio website: scrollytelling hero, testimonials, achievements, projects, 3D skills keyboard and 3D globe](.github/media/preview.gif)

▶️ [Watch the tour as a video (MP4)](.github/media/preview.mp4)

## 📑 Contents

[Features](#-features) · [AI chatbot](#-ai-rag-chatbot) · [Tech stack](#️-tech-stack) · [Getting started](#-getting-started) · [Make it yours](#-make-it-your-own) · [Deployment](#-deployment) · [FAQ](#-faq)

## 🔥 Features

### 🎬 Scrollytelling hero

- A cinematic portrait sequence that plays as you scroll, with separate frames for desktop and mobile
- A custom preloader that you can skip

### 🎹 Interactive 3D skills keyboard

- A **Spline** keyboard where each keycap is a skill
- Hover or press a key to see the skill's title and description

### 🌌 Space-themed 3D design

- Animated star field and a 3D Earth built with **Three.js** and **React Three Fiber**
- Heavy WebGL scenes unmount when off screen, which keeps mobile browsers stable

### ✨ Animations and micro-interactions

- **GSAP** and **Framer Motion** scroll, hover and reveal animations
- Elastic cursor, magnetic buttons, tilt cards, sound effects and hidden easter eggs

### 💼 Portfolio sections

- Testimonials, overview, an achievements timeline, project cards with detail pop-ups, skills and a contact form (**EmailJS**)

### 🔍 SEO and performance

- Open Graph image, meta tags, `sitemap.xml`, `robots.txt`, web manifest and a themed 404 page
- Below-the-fold sections are code-split and lazy loaded, and fonts are self-hosted

## 🤖 AI RAG chatbot

[![AI portfolio chatbot that answers questions from a resume, GitHub and LinkedIn with sources](.github/media/chatbot.jpg)](https://aichat.abhijitzende.com)

A **retrieval-augmented generation (RAG)** assistant that runs on the **Gemini free tier**, with no vector database. Full details are in [`chatbot/README.md`](chatbot/README.md).

- **Hybrid search:** BM25 keyword search and Gemini embeddings, merged with Reciprocal Rank Fusion
- **Grounded answers:** streamed replies with citations back to resume, GitHub, LinkedIn and portfolio sources
- **Free-tier protection:** per-visitor and global rate limits, a concurrency cap and a circuit breaker
- **Safety:** input validation, a prompt-injection screen and an off-topic short-circuit that skips the model call
- **Evaluation and tracing:** a golden-set eval script and a JSON trace for every request
- **Friendly UI:** a cat that walks along the message box and a dog that naps by the headline 🐱🐶

## 🛠️ Tech stack

| Area | Tools |
|---|---|
| Frontend | React 18, Vite, React Router |
| 3D and WebGL | Three.js, React Three Fiber, Drei, Spline Runtime, Maath |
| Animation | GSAP, Framer Motion, React Tilt, React Vertical Timeline |
| Styling | Tailwind CSS, PostCSS |
| Contact and analytics | EmailJS, Google Analytics 4 |
| AI chatbot | Node.js, Express, Google Gemini API, BM25 + embeddings, Server-Sent Events |
| Hosting | Ubuntu droplet, Nginx, Let's Encrypt, systemd |

## 🌟 Getting started

You need **Node.js 18 or newer** and npm.

```bash
git clone https://github.com/Abhiz2411/ai-3d-interactive-portfolio.git
cd ai-3d-interactive-portfolio
npm install
cp .env.example .env    # add your EmailJS keys for the contact form
npm run dev             # http://localhost:5173
```

The development server shows the full site. Add `?teaser` to the URL to preview the launch countdown screen.

Production build:

```bash
npm run build
npm run preview
```

### Run the AI chatbot locally

```bash
cd chatbot
npm install
cp .env.example .env    # add your free GEMINI_API_KEY and set DEV_OPEN=1
(cd web && npm install && npm run build)
npm run dev             # http://localhost:3001
```

On Windows, after that first setup, `.\dev-servers.cmd start` (or `stop`, `status`) runs the website and chatbot together.

## 🎨 Make it your own

| To change | Edit |
|---|---|
| Projects and achievements | `src/constants/index.js` |
| Skills on the 3D keyboard | `src/constants/skills.js` |
| About text and resume link | `src/components/About.jsx` |
| Colours and text styles | `src/styles.js`, `tailwind.config.cjs`, `src/index.css` |
| Hero frames | `public/assets/my-profile-hero-section*/` |
| Chat button link | set `VITE_CHAT_URL` |
| Analytics | set `VITE_GA_ID` to your own ID (otherwise mine is used) |
| Chatbot knowledge | `chatbot/data/sources/`, then `npm run ingest` |

Please replace my name, photos, testimonials, projects and chatbot data with your own before you publish.

```
├── src/                 # portfolio website (React)
│   ├── components/      # sections, 3D canvas, preloader, UI
│   ├── constants/       # your content lives here
│   └── utils/
├── public/              # static assets, SEO files
├── chatbot/             # RAG chatbot: server, web UI, data, deploy files
└── scripts/deploy.sh    # server deploy script
```

## 🚀 Deployment

- **Website:** `npm run build` creates a static `dist/` folder that any static host can serve. The live site runs on an Ubuntu server with Nginx, and [`scripts/deploy.sh`](scripts/deploy.sh) pulls, builds and publishes it.
- **Chatbot:** a Node service behind Nginx with systemd. See [`chatbot/deploy/`](chatbot/deploy/). Keep your API key only on the server.

## ❓ FAQ

**Can I use this as my own developer portfolio template?**
Yes. The code is MIT licensed. Swap in your own content, and a star or a credit link is appreciated.

**Do I need to pay for the AI chatbot?**
It is designed for the Gemini API free tier, and the rate limits help you stay within it. Check Google's current quotas.

**Do I need a vector database for the RAG chatbot?**
Not for a small corpus like a resume and GitHub profile. This one searches in memory.

## 🤝 Contributing

Issues and pull requests are welcome. Fork the repo, create a branch, commit your change and open a pull request.

## 💖 Acknowledgments

A big thank you to [Naresh Khatri](https://github.com/Naresh-Khatri/Portfolio), whose portfolio and 3D keyboard idea inspired my work. Thanks also to the Spline, Three.js, GSAP, Framer Motion and Tailwind CSS communities.

My earlier Next.js version lives at [3D-interactive-portfolio](https://github.com/Abhiz2411/3D-interactive-portfolio).

## 📄 License

[MIT](LICENSE)

## 📬 Contact

- **Website:** [abhijitzende.com](https://abhijitzende.com)
- **LinkedIn:** [Abhijit Zende](https://www.linkedin.com/in/zende-abhijit/)
- **GitHub:** [@Abhiz2411](https://github.com/Abhiz2411)
- **Email:** abhijitzende75@gmail.com

---

⭐ **Found this useful? Star the repo and share it!**
