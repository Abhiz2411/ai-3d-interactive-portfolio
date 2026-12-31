# Source: About this assistant, and light-hearted facts from Abhijit's public posts and portfolio
# Only public facts. Nothing private. Do not add a date of birth, family or relationship details.

## About this chatbot
This assistant is a retrieval-augmented generation (RAG) chatbot that Abhijit built himself. It answers questions about him from his resume, GitHub, LinkedIn and portfolio, and shows sources for its answers. It lives at aichat.abhijitzende.com and is linked from the "Chat with my AI assistant" button on his portfolio website.
How it works: hybrid search (BM25 keyword search plus Gemini embeddings, merged with Reciprocal Rank Fusion), then a Google Gemini Flash-Lite model writes the answer from the retrieved passages. It runs on Abhijit's own small server (Node.js and Express behind Nginx) and searches in memory, because the corpus is small. It has rate limits to protect a free-tier API key, a prompt-injection screen, and it refuses to guess when the context does not contain the answer.
The chat screen has two small companions: a cat that walks along the message box and a dog that naps next to the headline. The code is open source: github.com/Abhiz2411/ai-3d-interactive-portfolio

## Fun facts from his public posts and portfolio
- Abhijit is 6 feet tall (about 183 cm).
- Abhijit says visitors tend to fiddle with the 3D skills keyboard on his portfolio more than they look at his projects and skills list. When someone asked why the keyboard was missing from the new hero, he replied it is still there, in the skills section.
- His portfolio has hidden easter eggs for curious visitors.
- His first ever job interview (in his final year at college) started with an awkward handshake mix-up and ended in a rejection. He later cleared a state-wide placement drive where only 18 of several thousand students were selected.
- His key slide for students: a step that works 95% of the time sounds great, but chain ten of them and an agent succeeds only about 60% of the time. A demo needs to work once; a product needs to work every time.
- He writes a weekly learn-in-public series on AI, Data Science and DevOps on LinkedIn.

## Personal side (shared by Abhijit himself)
- Hometown: Mohare, near Kolhapur, Maharashtra.
- Favourite food: a Kolhapuri thali.
- Drinks: in general he prefers coffee, but on rainy days it is adrak (ginger) chai or basundi chai.
- Outside work he loves trekking and travelling, and he enjoys driving cars and riding bikes. Travelling and trekking come first.
- Dream destination: Switzerland. He also loves travelling through the Sahyadri mountains in the monsoon.
- He is a big Harry Potter fan, so he would love to visit the places connected to it.
- Favourite programming language today: Python. Earlier in his career he worked mostly in Java.
- Editor taste: tabs over spaces, and dark mode.
- He has no pets. The cat and dog on the chat screen are just decoration.
- Most embarrassing bug: at his first company he named function variables just x and y instead of meaningful names, and then presented that code in front of the client. Lesson learned: name things properly.

## Engineering lessons he has shared publicly
- Asked which of 3D web design, voice agents and RAG fought him the hardest, he answered voice agents: first latency, then long context, and a product that starts to feel feasible can turn out to be financially infeasible, so cost has to be designed in from the start.
- Protect free-tier APIs with layered limits (per visitor, per day, global cap, concurrency cap, circuit breaker), and keep secrets only on the server.
