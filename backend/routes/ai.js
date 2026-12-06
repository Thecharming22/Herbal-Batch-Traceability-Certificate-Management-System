import express from "express";
import Groq from "groq-sdk";
import Batch from "../models/Batch.js";

const router = express.Router();

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// Model name can be changed from Render Environment (GROQ_MODEL)
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

router.post("/insights", async (req, res) => {
  try {
    // 1. Fetch latest batch records from database
    const batches = await Batch.find()
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    // 2. If there is no batch data
    if (batches.length === 0) {
      return res.json({
        summary: "No historical batch data available.",
        predictedYield: 0,
        lowYieldMessage: "No batch records available.",
        alerts: ["📂 Add more batch records to generate AI insights."],
        chartData: [],
      });
    }

    // 3. Convert batch data into a clean format
    const batchData = batches.map((batch) => ({
      batchId: batch.batchId,
      plantVariety: batch.plantVariety,
      yield: Number(batch.yield) || 0,
      harvestDate: batch.harvestDate,
      distillationDate: batch.distillationDate,
      status: batch.status,
    }));

    // 4. Calculations (done by our own code, so they always work)
    const totalYield = batchData.reduce((sum, b) => sum + b.yield, 0);
    const averageYield = totalYield / batchData.length;
    const predictedYield = Math.round(averageYield);

    const lowYieldBatches = batchData.filter(
      (b) => b.yield < averageYield * 0.8
    );

    const lowYieldMessage =
      lowYieldBatches.length > 0
        ? `Low yield detected in batch(es): ${lowYieldBatches
            .map((b) => b.batchId)
            .join(", ")}`
        : "No abnormal yield detected.";

    const alerts =
      lowYieldBatches.length > 0
        ? [`⚠ ${lowYieldMessage}`]
        : ["✅ No abnormal yield detected."];

    // 5. Instruction for AI
    const prompt = `
You are Herbal AI, an AI analytics assistant for a Herbal Batch Traceability System.

Analyze the following real batch records:

${JSON.stringify(batchData, null, 2)}

Return a clear analysis containing:
1. Average yield
2. Expected yield for the next batch
3. Low yield batch detection
4. Important alerts
5. Short summary

IMPORTANT:
- Use only the provided batch data.
- Do not invent batch IDs or yield values.
- If there is not enough data, clearly mention it.
- Keep the answer concise and useful for a dashboard.
`;

    // 6. AI call (if it fails, the dashboard still gets calculated data)
    let aiReply = "";
    try {
      const completion = await groq.chat.completions.create({
        model: GROQ_MODEL,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
        max_completion_tokens: 2000,
        reasoning_effort: "low",
      });

      aiReply = completion.choices[0]?.message?.content || "";
    } catch (aiError) {
      console.error("Groq AI Error:", aiError.message);
    }

    // 7. Fallback text if AI did not reply
    if (!aiReply) {
      aiReply = `Average yield is ${averageYield.toFixed(
        2
      )}. Expected yield for the next batch is about ${predictedYield}. ${lowYieldMessage}`;
    }

    // 8. Send response to frontend
    res.json({
      success: true,
      insight: aiReply,
      averageYield: Number(averageYield.toFixed(2)),
      predictedYield,
      lowYieldMessage,
      alerts,
      chartData: batchData.map((b) => ({
        batchId: b.batchId,
        yield: b.yield,
      })),
    });
  } catch (error) {
    console.error("AI Insights Error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to generate AI insights.",
    });
  }
});

export default router;