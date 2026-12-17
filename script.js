console.log("KINDSPACE script loaded");
import { pipeline, env } from
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

env.allowRemoteModels = true;
env.allowLocalModels = false;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const MAX_TEXT = 2000;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

let sentimentModel;
let toxicityModel;
let contextModel;
let modelPromise;
let activityChart;
let analysisCount = 0;
let chatCount = 0;
let ocrBusy = false;
let toastTimer;

// --------------------------------------------------
// GENERAL UTILITIES
// --------------------------------------------------

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.classList.remove("show");
  }, 2800);
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function cleanText(value, maximum = MAX_TEXT) {
  return String(value || "")
    .normalize("NFC")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maximum);
}

function addMessage(parent, className, text, avatar) {
  const message = makeElement("div", `message ${className}`);
  const icon = makeElement("div", "message-avatar", avatar);
  const bubble = makeElement("div", "bubble", text);

  message.append(icon, bubble);
  parent.append(message);
  parent.scrollTop = parent.scrollHeight;
}

function updateStats() {
  $("#analysisCount").textContent = analysisCount;
  $("#chatCount").textContent = chatCount;

  const completedChallenges =
    document.querySelectorAll(".challenge-check:checked").length;

  const sidebarChallengeCount =
    document.getElementById("challengeCount");

  if (sidebarChallengeCount) {
    sidebarChallengeCount.textContent = completedChallenges;
  }

  updateChart();
}
// --------------------------------------------------
// NAVIGATION
// --------------------------------------------------

function showPage(pageName) {
  const target = document.getElementById(`page-${pageName}`);
  if (!target) return;

  $$(".page").forEach(page => page.classList.remove("active"));
  target.classList.add("active");

  $$(".nav-link").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === pageName
    );
  });

  $("#sidebar").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

$$(".nav-link").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

$$("[data-go]").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.go);
  });
});

$("#menuButton").addEventListener("click", () => {
  $("#sidebar").classList.toggle("open");
});

// --------------------------------------------------
// DASHBOARD CHART
// --------------------------------------------------

function updateChart() {
  const canvas = $("#activityChart");
  if (!canvas || !window.Chart) return;

  const values = [
    analysisCount,
    chatCount,
    $$(".challenge-check:checked").length
  ];

  if (activityChart) {
    activityChart.data.datasets[0].data = values;
    activityChart.update();
    return;
  }

  activityChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: ["AI analyses", "Chat messages", "Challenges"],
      datasets: [{
        label: "Activities",
        data: values,
        backgroundColor: ["#8978ec", "#f0a78b", "#6fc8a1"],
        borderRadius: 9,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
          grid: { color: "#f0eef5" }
        },
        x: {
          grid: { display: false }
        }
      }
    }
  });
}

window.addEventListener("load", updateChart);

// --------------------------------------------------
// PRETRAINED MACHINE-LEARNING MODELS
// --------------------------------------------------

async function loadModels() {
  if (sentimentModel && toxicityModel && contextModel) return;
  if (modelPromise) return modelPromise;

  modelPromise = (async () => {
    $("#modelStatus").textContent =
      "Downloading AI models. The first download may take several minutes...";

    const options = { dtype: "q8" };

    const models = await Promise.all([
      pipeline(
        "text-classification",
        "Horizon-Labs/multilingual-sentiment-small",
        options
      ),
      pipeline(
        "text-classification",
        "Xenova/toxic-bert",
        options
      ),
      pipeline(
        "zero-shot-classification",
        "Xenova/mobilebert-uncased-mnli",
        options
      )
    ]);

    sentimentModel = models[0];
    toxicityModel = models[1];
    contextModel = models[2];

    $("#modelStatus").textContent =
      "All three predictive models are ready.";
  })();

  try {
    await modelPromise;
  } catch (error) {
    modelPromise = null;
    sentimentModel = null;
    toxicityModel = null;
    contextModel = null;
    throw error;
  }
}

function findScore(results, label) {
  const found = results.find(
    item => item.label.toLowerCase() === label.toLowerCase()
  );

  return found ? found.score : 0;
}

function findZeroShotScore(result, label) {
  const index = result.labels.findIndex(
    item => item.toLowerCase() === label.toLowerCase()
  );

  return index >= 0 ? result.scores[index] : 0;
}

// --------------------------------------------------
// ANALYSIS RESULT CARDS
// --------------------------------------------------

function addResultCard(title, description, score) {
  const card = makeElement("article", "result-card");
  const heading = makeElement("h3", "", title);
  const paragraph = makeElement("p", "", description);

  card.append(heading, paragraph);

  if (typeof score === "number" && Number.isFinite(score)) {
    const percentage = Math.round(
      Math.max(0, Math.min(1, score)) * 100
    );

    const line = makeElement("div", "score-line");
    const left = makeElement("span", "", "Model score");
    const right = makeElement("strong", "", `${percentage}%`);

    line.append(left, right);

    const track = makeElement("div", "score-track");
    const fill = makeElement("div", "score-fill");
    fill.style.width = `${percentage}%`;

    track.append(fill);
    card.append(line, track);
  }

  $("#analysisResults").append(card);
}

function addAnalysisNotice(message) {
  const notice = makeElement("div", "notice-card", message);
  $("#analysisResults").append(notice);
}

// --------------------------------------------------
// OPTIONAL CONVERSATION CONTEXT
// --------------------------------------------------

function ensureConversationContextField() {
  if ($('#conversationContext')) return;

  const messageInput = $('#analysisText');
  if (!messageInput || !messageInput.parentElement) return;

  const wrapper = makeElement('div', 'conversation-context');
  wrapper.style.margin = '0 0 16px';

  const label = makeElement(
    'label',
    '',
    'Optional: add the surrounding conversation for better context'
  );
  label.htmlFor = 'conversationContext';
  label.style.display = 'block';
  label.style.fontWeight = '600';
  label.style.marginBottom = '7px';

  const contextInput = makeElement('textarea');
  contextInput.id = 'conversationContext';
  contextInput.rows = 3;
  contextInput.maxLength = 3000;
  contextInput.placeholder = 'For example, include the messages immediately before and after the message you want to analyse. Remove names and private details.';
  contextInput.setAttribute('aria-describedby', 'conversationContextHint');
  contextInput.style.width = '100%';
  contextInput.style.boxSizing = 'border-box';
  contextInput.style.padding = '12px';
  contextInput.style.border = '1px solid #d8d3e8';
  contextInput.style.borderRadius = '10px';
  contextInput.style.font = 'inherit';
  contextInput.style.resize = 'vertical';

  const hint = makeElement(
    'small',
    '',
    'This helps the model compare wording with the surrounding discussion. It does not guarantee that sarcasm, jokes or slang will be understood.'
  );
  hint.id = 'conversationContextHint';
  hint.style.display = 'block';
  hint.style.marginTop = '6px';
  hint.style.color = '#6b6678';

  wrapper.append(label, contextInput, hint);
  messageInput.parentElement.insertBefore(wrapper, messageInput);
}

ensureConversationContextField();

// --------------------------------------------------
// PREDICTIVE AI TEXT ANALYSIS
// --------------------------------------------------

async function analyseMessage() {
  const input = $("#analysisText");
  const text = cleanText(input.value);

  if (!text) {
    toast("Please enter a message first.");
    input.focus();
    return;
  }

  if (text.length < 3) {
    toast("Please enter a longer message.");
    return;
  }

  const conversationContext = cleanText(
    $('#conversationContext')?.value || '',
    3000
  );
  const contextText = conversationContext
    ? `Surrounding conversation:\n${conversationContext}\n\nMessage to analyse:\n${text}`
    : text;

  const button = $("#analyseButton");
  button.disabled = true;
  button.textContent = "Analysing...";

  $("#analysisResults").replaceChildren();

  try {
    await loadModels();

    $("#modelStatus").textContent =
      "Predictive AI models are examining the message...";

    const contextLabels = [
  "possible targeted online harassment",
  "friendly joking between people",
  "respectful disagreement",
  "supportive and encouraging communication"
];

    const emotionLabels = [
      "anger",
      "sadness",
      "joy",
      "fear",
      "gratitude",
      "neutral emotional tone"
    ];

    // These are interpretation candidates, not guaranteed sarcasm/slang detectors.
    const interpretationLabels = [
      "sarcastic or ironic wording where the intended meaning may differ from the literal words",
      "informal slang, internet expressions or conversational abbreviations",
      "literal and straightforward wording"
    ];

    const [sentiment, toxicity, context, emotion, interpretation] =
      await Promise.all([
        sentimentModel(text),
        toxicityModel(text, { top_k: null }),
        contextModel(contextText, contextLabels, { multi_label: true }),
        contextModel(text, emotionLabels, { multi_label: true }),
        contextModel(contextText, interpretationLabels, { multi_label: false })
      ]);

    // 1. Sentiment
    const sentimentResult = sentiment[0];
    const label = sentimentResult.label.toLowerCase();

    const sentimentLabels = {
      positive: "Positive sentiment",
      negative: "Negative sentiment",
      neutral: "Neutral sentiment"
    };

    const sentimentName = sentimentLabels[label];

    if (!sentimentName) {
      throw new Error("Unexpected sentiment label: " + sentimentResult.label);
    }

    addResultCard(
      "Sentiment prediction",
      `The model predicts ${sentimentName.toLowerCase()}. This describes the wording, not the person's actual feelings.`,
      sentimentResult.score
    );

    // 2. Toxicity
    const toxicityCategories = [
      "toxic",
      "insult",
      "threat",
      "identity_hate",
      "severe_toxic",
      "obscene"
    ];

    const toxicityResults = toxicity
      .filter(item =>
        toxicityCategories.includes(item.label.toLowerCase())
      )
      .sort((a, b) => b.score - a.score);

    if (toxicityResults.length) {
      const top = toxicityResults[0];

      addResultCard(
        "Toxic-language screening",
        `Highest returned category: ${top.label.replaceAll("_", " ")}. A high score is a reason to review the conversation, not proof of bullying.`,
        top.score
      );
    }

    // 3. Context
    const harassmentScore = findZeroShotScore(
      context,
      "possible targeted online harassment"
    );

    const jokingScore = findZeroShotScore(
      context,
      "friendly joking between people"
    );

    const disagreementScore = findZeroShotScore(
      context,
      "respectful disagreement"
    );

    const supportScore = findZeroShotScore(
      context,
      "supportive and encouraging communication"
    );

    addResultCard(
      "Context: possible harassment",
      "The model compares the text with a possible online-harassment category.",
      harassmentScore
    );

    addResultCard(
      "Context: friendly joking",
      "The model compares the text with friendly joking.",
      jokingScore
    );

    addResultCard(
      "Context: respectful disagreement",
      "The model compares the text with ordinary disagreement.",
      disagreementScore
    );

    addResultCard(
      "Context: supportive communication",
      "The model compares the text with supportive communication.",
      supportScore
    );

    // 4. Emotion estimation
    const emotionRanked = emotion.labels
      .map((label, index) => ({
        label,
        score: emotion.scores[index]
      }))
      .sort((a, b) => b.score - a.score);

    const leadingEmotion = emotionRanked[0];

    addResultCard(
      "Possible emotional tone",
      `The model's strongest category is "${leadingEmotion.label}". Text alone cannot establish someone's emotional state.`,
      leadingEmotion.score
    );

    // 5. Sarcasm, slang and uncertainty review
    const interpretationScore = interpretation.scores[0];
    const secondInterpretationScore = interpretation.scores[1] ?? 0;
    const interpretationMargin =
      interpretationScore - secondInterpretationScore;

    const sarcasmScore = findZeroShotScore(
      interpretation,
      interpretationLabels[0]
    );

    const slangScore = findZeroShotScore(
      interpretation,
      interpretationLabels[1]
    );

    addResultCard(
      "Possible sarcasm or irony",
      "This is an experimental language interpretation. Sarcasm often depends on tone, shared knowledge and conversation history.",
      sarcasmScore
    );

    addResultCard(
      "Possible slang or informal wording",
      "This score indicates a resemblance to informal language. Slang is not automatically harmful or negative.",
      slangScore
    );

    const needsReview =
      interpretationScore < 0.45 || interpretationMargin < 0.08;

    if (needsReview) {
      addAnalysisNotice(
        "Uncertain interpretation: the model did not clearly distinguish the wording style. Review the surrounding conversation instead of treating this result as a verdict."
      );
    }

    if (
      !conversationContext &&
      (sarcasmScore >= 0.35 || slangScore >= 0.35 || needsReview)
    ) {
      addAnalysisNotice(
        "More context may help: add a few surrounding messages above and analyse again. Remove names, usernames, phone numbers and other private details first."
      );
    } else if (conversationContext) {
      addAnalysisNotice(
        "Surrounding conversation was included in context analysis. The model can still misunderstand sarcasm, humour, slang or relationships."
      );
    }

    // 6. Guidance
    let guidance;

    if (harassmentScore >= 0.55) {
      guidance =
        "The model found a stronger resemblance to possible online harassment. Review the full conversation and consider whether someone is being repeatedly targeted. If this is happening to someone, seek support from a trusted adult.";
    } else if (supportScore >= 0.5) {
      guidance =
        "The model found a stronger resemblance to supportive communication. Positive messages can help create a welcoming online environment.";
    } else if (disagreementScore >= 0.5) {
      guidance =
        "The model found a stronger resemblance to disagreement. Different opinions are normal; focus on ideas rather than attacking people.";
    } else {
      guidance =
        "The model's context prediction is not decisive. Consider the conversation history, relationship between the people and the effect of the message.";
    }

    addResultCard("Suggested reflection", guidance);

    addAnalysisNotice(
      "Important: These model scores are not calibrated probabilities. Sarcasm and slang results are experimental estimates, not reliable detections. Language, dialect, humour and missing context can affect results. Never use this analysis as the sole basis for judging a person."
    );

    analysisCount++;
    updateStats();

    $("#modelStatus").textContent =
      "Analysis completed successfully.";

    toast("Predictive AI analysis completed.");
  } catch (error) {
    console.error("Analysis error:", error);

    $("#modelStatus").textContent =
      "AI models could not load. Check your internet connection and try again.";

    addAnalysisNotice(
      "No fallback keyword classifier was used. The application will not pretend to provide a predictive result when its models are unavailable."
    );
  } finally {
    button.disabled = false;
    button.textContent = "✧ Analyse with predictive AI";
  }
}

$("#analyseButton").addEventListener("click", analyseMessage);

$("#analysisText").addEventListener("input", event => {
  $("#charCount").textContent =
    `${event.target.value.length} / ${MAX_TEXT}`;
});

const examples = {
  positive:
    "Thank you for helping me with the project. Your ideas were really thoughtful!",
  negative:
    "Nobody wants your opinion. You should stop speaking in this group.",
  neutral:
    "The assignment has been moved to Friday. Please check the updated schedule."
};

$$(".example-chip").forEach(button => {
  button.addEventListener("click", () => {
    const text = examples[button.dataset.example];
    $("#analysisText").value = text;
    $("#charCount").textContent = `${text.length} / ${MAX_TEXT}`;
  });
});

// --------------------------------------------------
// KINDNESS CHATBOT
// --------------------------------------------------

const chatLabels = [
  "a person is being bullied or targeted online",
  "someone is feeling upset or excluded",
  "a disagreement is happening online",
  "someone needs help responding kindly",
  "someone is asking about online privacy or safety",
  "a person is sharing good news or gratitude"
];


async function generateKindResponse(userText) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: userText
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error || 'KINDORA could not respond.'
    );
  }

  if (typeof data.reply !== 'string' || !data.reply.trim()) {
    throw new Error('KINDORA returned an invalid response.');
  }

  return data.reply.trim();
}

async function sendChatMessage() {
  const input = $("#chatInput");
  const text = cleanText(input.value, 1000);

  if (!text) {
    toast("Please type a message first.");
    return;
  }

  const chatWindow = $("#chatMessages");

  addMessage(chatWindow, "user-message", text, "You");
  input.value = "";

  const button = $("#chatForm button[type='submit']");
  button.disabled = true;
  button.textContent = "Thinking...";

  try {
  const reply = await generateKindResponse(text);

  addMessage(chatWindow, "bot-message", reply, "K");
  chatCount++;
  updateStats();

} catch (error) {
  console.error("KINDORA chat error:", error);

  addMessage(
    chatWindow,
    "bot-message",
    "KINDORA is temporarily unavailable because its AI service has not been configured yet. Please try again later.",
    "💜"
  );

} finally {
  button.disabled = false;
  button.textContent = "Send ↑";
}
}


$("#chatForm").addEventListener("submit", event => {
  event.preventDefault();
  sendChatMessage();
});

// --------------------------------------------------
// KINDORA VIDEO REFLECTION COMPANION
// --------------------------------------------------

const reflectionButton = $("#reflectionAIButton");

reflectionButton.addEventListener("click", async () => {
  const reflection = cleanText(
    $("#videoReflection").value,
    1000
  );

  const result = $("#reflectionAIResult");

  if (!reflection) {
    toast("Please write your reflection first.");
    return;
  }

  reflectionButton.disabled = true;
  reflectionButton.textContent = "KINDORA is thinking...";

  result.hidden = false;
  result.replaceChildren(
    makeElement("p", "", "💜 KINDORA is reading your reflection...")
  );

  const prompt = `
You are KINDORA, the supportive reflection companion
inside the KINDSPACE AI Video Hub.

A student has watched digital citizenship learning videos
and written this reflection:

"${reflection}"

Your task is to respond supportively and age-appropriately.

Please:
1. Acknowledge the student's idea or effort.
2. Mention one useful insight from their reflection.
3. Give one practical suggestion they could try.
4. End with one thoughtful question that encourages
   further reflection.

Be warm, respectful and encouraging.
Do not judge, grade or criticise the student.
Do not invent things the student did not say.
Do not write a completely new reflection for them.
Keep your response concise and easy to understand.
If the reflection is unclear, gently ask them to explain more.
`;

  try {
    const reply = await generateKindResponse(prompt);

    result.replaceChildren(
      makeElement("h3", "", "💜 KINDORA's Supportive Suggestions"),
      makeElement("p", "reflection-ai-text", reply)
    );

  } catch (error) {
    console.error("Reflection AI error:", error);

    result.replaceChildren(
      makeElement(
        "p",
        "",
        "KINDORA could not generate suggestions right now. Please try again."
      )
    );

  } finally {
    reflectionButton.disabled = false;
    reflectionButton.textContent = "💜 Get AI Reflection Suggestions";
  }
});

// Clear chat and restore welcome message
$("#clearChat").addEventListener("click", () => {
  const chatWindow = $("#chatMessages");

  chatWindow.replaceChildren();

  addMessage(
    chatWindow,
    "bot-message",
    "Hello! Welcome to KINDSPACE. Tell me about an online situation, or ask how to communicate more kindly. Please don't share personal details.",
    "💜"
  );

  toast("Chat cleared successfully.");
});

// Chatbot quick suggestions
$$(".suggestion-chip").forEach(button => {
  button.addEventListener("click", () => {
    const input = $("#chatInput");

    input.value = button.dataset.chat;
    sendChatMessage();
  });
});
 // --------------------------------------------------
// FACT CHECKING ASSISTANT
// --------------------------------------------------

function checkFact() {
  const input = $("#claimInput");
  const claim = cleanText(input.value, 1000);

  if (!claim) {
    toast("Enter a claim to investigate.");
    return;
  }

  const searchUrl =
    "https://www.google.com/search?q=" +
    encodeURIComponent(claim + " fact check");

  const opened = window.open(searchUrl, "_blank", "noopener,noreferrer");

  if (!opened) {
    toast("Your browser blocked the new tab. Allow pop-ups and try again.");
    return;
  }

  addAnalysisNotice(
    "A search has been opened. Compare reliable sources, check the publication date and look for supporting evidence. Google Search does not automatically verify whether a claim is true."
  );
}

$("#factSearch").addEventListener("click", checkFact);

// --------------------------------------------------
// IMAGE TEXT EXTRACTION (OCR)
// --------------------------------------------------

async function analyseImage() {
  const fileInput = $("#imageInput");
  const file = fileInput.files?.[0];

  if (!file) {
    toast("Please select an image first.");
    return;
  }

  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    toast("Please upload a PNG, JPG or WEBP image.");
    return;
  }

  if (file.size > MAX_IMAGE_SIZE) {
    toast("The image must be smaller than 5 MB.");
    return;
  }

  if (ocrBusy) return;

  ocrBusy = true;
  const button = $("#imageInput");
button.disabled = true;
$("#ocrStatus").textContent = "Extracting text...";
  try {
    if (!window.Tesseract) {
      throw new Error("OCR library is unavailable.");
    }

    const result = await Tesseract.recognize(file, "eng");
    const extractedText = cleanText(result.data.text, 4000);

    $("#ocrOutput").value = extractedText || "No readable text was found.";

    if (extractedText) {
      addAnalysisNotice(
        "OCR extracts readable text from the image. It does not understand the full image, identify people, or determine the complete meaning of the scene."
      );
    }
  } catch (error) {
    console.error("OCR error:", error);
    $("#ocrOutput").value =
      "Text extraction could not be completed. Check your internet connection and try again.";
    } finally {
    ocrBusy = false;
    button.disabled = false;
  }
}

$("#imageInput").addEventListener("change", analyseImage);
// Send extracted OCR text to AI Analysis
$("#sendOCR").addEventListener("click", () => {
  const extractedText = cleanText($("#ocrOutput").value, 2000);

  if (!extractedText) {
    toast("Please extract some text from an image first.");
    return;
  }

  // Transfer extracted text
  $("#analysisText").value = extractedText;

  // Update the character counter
  $("#analysisText").dispatchEvent(
    new Event("input", { bubbles: true })
  );

  // Navigate to AI Analysis
  document.querySelector('[data-page="analysis"]').click();

  toast("Text sent to AI Analysis!");
});
// --------------------------------------------------
// INTERACTIVE DIGITAL KINDNESS STORIES
// --------------------------------------------------



// --------------------------------------------------
// INTERACTIVE STORIES
// --------------------------------------------------

const stories = {
  group: {
    title: "The Group Chat",
    setup:
      "It is Friday afternoon, and your class has just finished giving presentations. Later, you open your class group chat and notice that several students are discussing a mistake one classmate made during their presentation. At first, someone shares a laughing emoji, but soon more people begin making jokes. The student who made the mistake is also in the group. They try to explain what happened, but nobody seems interested in listening. Instead, the comments continue, and the student eventually stops replying. You notice that the conversation is no longer harmless fun because one person is becoming the target. You feel uncomfortable watching this happen, but you are worried that the others might make fun of you if you speak up. You now have to decide whether to join in, ignore the situation or do something to support your classmate.",
    choices: [
      {
        text: "Join the jokes so everyone accepts you.",
        feedback:
          "This is not a kind choice. Joining the jokes may make your classmate feel even more embarrassed and isolated. It can also encourage others to continue making fun of them. Fitting in should never require hurting another person. Think about how you would feel if the group were laughing at you.",
        lesson:
          "Lesson: Do not participate in cyberbullying just to fit in. Small acts of support can make a difference."
      },
      {
        text: "Change the conversation and support the student.",
        feedback:
          "This is a thoughtful decision. You can calmly remind the group to be respectful and privately check whether your classmate is okay. You do not need to start an argument with everyone. If the behaviour continues, consider asking a trusted teacher or adult for help.",
        lesson:
          "Lesson: Stand up for kindness, support people who are being targeted and seek help when needed."
      },
      {
        text: "Share screenshots with another group.",
        feedback:
          "Sharing the conversation elsewhere could spread the embarrassment and expose private messages. It may make the situation much worse. Avoid circulating the screenshots unnecessarily. If you need help, speak privately with a trusted adult instead.",
        lesson:
          "Lesson: Respect privacy and avoid spreading hurtful content."
      }
    ]
  },

  viral: {
    title: "The Viral Headline",
    setup:
      "One evening, you are scrolling through your social media feed when a dramatic headline catches your attention. It claims that a major event has happened and includes a shocking image. The post already has thousands of likes and comments. A few minutes later, your friend forwards the same message to your class group chat, and several classmates immediately believe it. Some students begin sharing it with other groups without checking whether it is true. However, the post does not clearly mention its original source, publication date or supporting evidence. You try searching for the original report but cannot find a trustworthy source confirming the claim. You begin wondering whether the headline is accurate or misleading. Your friends are waiting for you to forward it too. You must decide whether to spread the message or investigate it before sharing.",
    choices: [
      {
        text: "Forward it immediately.",
        feedback:
          "Forwarding an unverified claim can help misinformation spread. Other people may believe it simply because it came from someone they trust. Even a popular post can be inaccurate. Pause before sharing information that could mislead or worry others.",
        lesson:
          "Lesson: Think before you share. Speed and popularity do not make information reliable."
      },
      {
        text: "Check reliable sources before sharing.",
        feedback:
          "Excellent media literacy! Look for the original publisher, check the publication date, compare independent reliable reports and examine whether the image is being used in its correct context. If you cannot verify the claim, do not forward it as fact.",
        lesson:
          "Lesson: Verify information using reliable evidence before sharing it."
      },
      {
        text: "Believe it because thousands of people shared it.",
        feedback:
          "Popularity is not proof. Posts can become viral before anyone checks whether they are true. Likes, views and forwarded messages do not replace evidence. A responsible internet user checks information instead of following the crowd.",
        lesson:
          "Lesson: Question dramatic claims and look for trustworthy sources."
      }
    ]
  },

  photo: {
    title: "The Shared Photo",
    setup:
      "Your class has just finished a fun school event, and you and your friends have taken several group photographs. Everyone is laughing, and you think the pictures would make a great social media post. One of your friends selects a photograph and prepares to upload it. However, another student in the picture looks uncomfortable and mentions that they do not want the photograph shared online. A few friends say that it is only a funny picture and that it does not matter. They encourage your friend to post it anyway because everyone looks happy in the photograph. You realise that the picture includes other people's faces and that posting it without permission could affect their privacy. You do not want to spoil the fun, but you also believe that everyone's boundaries should be respected. What would you do in this situation?",
    choices: [
      {
        text: "Post the photograph without asking.",
        feedback:
          "This ignores the other student's wishes. A photograph may seem harmless to one person but uncomfortable to someone else. Once shared, it may be copied or seen by people beyond the intended audience. Respect the privacy of everyone in the picture.",
        lesson:
          "Lesson: Always consider other people's privacy before sharing their photographs."
      },
      {
        text: "Ask everyone for permission first.",
        feedback:
          "A respectful decision! Ask everyone pictured whether they are comfortable with the photograph being shared. If someone says no, respect that decision. You can choose another photograph or keep the picture private. Consent and privacy matter online as well as offline.",
        lesson:
          "Lesson: Ask permission before posting photographs or personal information about others."
      },
      {
        text: "Tag everyone without checking.",
        feedback:
          "Tagging can draw attention to someone's profile and reveal information they may prefer to keep private. It is important to ask before tagging people or sharing their photographs. Being careful online protects everyone's boundaries.",
        lesson:
          "Lesson: Respect people's choices about their online identity and privacy."
      }
    ]
  },

  argument: {
    title: "The Online Argument",
    setup:
      "Two classmates begin discussing a topic in an online comment section. At first, they simply have different opinions, and both explain their points of view. However, after a few replies, the discussion becomes personal. One student starts making rude comments, and the other responds angrily. Soon, several more classmates join the conversation, some supporting one side and others supporting the other. The original topic is almost forgotten, and the comments are becoming increasingly disrespectful. You are also part of the discussion, and you strongly disagree with one of the opinions. You want to express what you think, but you do not want the situation to become worse. You wonder whether you should reply, encourage everyone to calm down or leave the conversation. How can you handle the disagreement while still respecting the people involved?",
    choices: [
      {
        text: "Reply with a personal insult.",
        feedback:
          "Personal attacks can make the disagreement worse and hurt the people involved. They also move attention away from the actual topic. You can disagree with an idea without insulting the person who expressed it.",
        lesson:
          "Lesson: Criticise ideas respectfully, not people personally."
      },
      {
        text: "Explain your opinion respectfully or step away.",
        feedback:
          "A constructive choice! You can explain why you disagree, listen to the other person's point of view and use calm language. If the conversation becomes hostile, stepping away is perfectly reasonable. You do not have to win every online argument.",
        lesson:
          "Lesson: Respectful communication matters even when people have different opinions."
      },
      {
        text: "Encourage everyone to take sides.",
        feedback:
          "Turning a disagreement into a competition can increase tension and divide classmates. More people joining an argument does not make it more productive. Encourage people to discuss ideas respectfully instead of treating the conversation like a battle.",
        lesson:
          "Lesson: Promote understanding instead of creating divisions."
      }
    ]
  }
};


// OPEN AND DISPLAY STORIES

$$(".story-open").forEach(button => {
  button.addEventListener("click", () => {
    const story = stories[button.dataset.story];
    const reader = $("#storyReader");

    if (!story || !reader) return;

    reader.replaceChildren();
    reader.hidden = false;

    // Story heading
    reader.append(
      makeElement("span", "eyebrow", "INTERACTIVE STORY"),
      makeElement("h2", "", story.title)
    );

    // Long story paragraph
    const storyParagraph = makeElement(
      "p",
      "story-paragraph",
      story.setup
    );

    reader.append(storyParagraph);

    // Decision heading
    reader.append(
      makeElement("h3", "story-question", "What would you do?")
    );

    // Choice buttons
    const choices = makeElement("div", "story-choices");

    story.choices.forEach((choice, index) => {
      const choiceButton = makeElement(
        "button",
        "story-choice-button",
        `${index + 1}. ${choice.text}`
      );

      choiceButton.type = "button";

      choiceButton.addEventListener("click", () => {
        const previous = reader.querySelector(".story-feedback");

        if (previous) {
          previous.remove();
        }

        const feedback = makeElement(
          "div",
          "story-feedback"
        );

        feedback.append(
          makeElement("h3", "", "Your decision"),
          makeElement("p", "", choice.feedback),
          makeElement("h4", "", "Digital Kindness Lesson"),
          makeElement("p", "", choice.lesson)
        );

        choices.after(feedback);
      });

      choices.append(choiceButton);
    });

    reader.append(choices);

    reader.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  });
});

// --------------------------------------------------
// DIGITAL KINDNESS CHALLENGES
// --------------------------------------------------

function updateChallengeProgress() {
  const checks = $$(".challenge-check");
  const completed = checks.filter(check => check.checked).length;

  $("#challengeProgress").textContent =
    `${completed} of ${checks.length} challenges completed`;

  const progress = checks.length
    ? (completed / checks.length) * 100
    : 0;

  $("#challengeBar").style.width = `${progress}%`;

  updateStats();
}

$$(".challenge-check").forEach(check => {
  check.addEventListener("change", updateChallengeProgress);
});

updateChallengeProgress();

// --------------------------------------------------
// WELLBEING RESOURCES
// --------------------------------------------------

const wellbeingTips = [
  "Take regular breaks from screens and make time for offline activities.",
  "Think before posting. Once something is shared, it may be difficult to control where it goes.",
  "Use respectful language, even when you disagree with someone.",
  "Check the source, date and evidence before sharing information.",
  "Keep passwords private and avoid sharing sensitive personal information.",
  "If an online interaction worries you, talk to a trusted adult."
];

function displayWellbeingTip() {
  const index = Math.floor(Math.random() * wellbeingTips.length);
  $("#wellbeingTip").textContent = wellbeingTips[index];
}

$("#newTipButton").addEventListener("click", displayWellbeingTip);

displayWellbeingTip();

// --------------------------------------------------
// ACCESSIBILITY AND STARTUP
// --------------------------------------------------

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    $("#sidebar")?.classList.remove("open");
  }
});

updateStats();

$("#modelStatus").textContent =
  "AI models will load when you start your first analysis.";

console.log("KINDSPACE AI initialised.");              
