import pool from '../config/db.js';
import { analyzeCheatPattern } from '../utils/cheatPattern.js';
import { callClaude } from '../utils/claudeClient.js';

export const generateStudyPlan = async (req, res) => {
  const { attemptId } = req.params;
  try {
    // Get attempt data with questions and answers
    const [attempts] = await pool.query(`
      SELECT sa.*, e.title as exam_title, eq.marks as question_marks, qb.question_text, qb.correct_answer, qb.topic, qb.difficulty
      FROM student_attempts sa
      JOIN exams e ON sa.exam_id = e.id
      LEFT JOIN exam_questions eq ON e.id = eq.exam_id
      LEFT JOIN question_bank qb ON eq.question_bank_id = qb.id
      WHERE sa.id = ?
    `, [attemptId]);
    
    if (attempts.length === 0) return res.status(404).json({ error: 'Attempt not found' });
    
    const attempt = attempts[0];
    const answers = typeof attempt.answers === 'string' ? JSON.parse(attempt.answers || '{}') : (attempt.answers || {});
    
    // Analyze performance by topic
    const topicPerformance = {};
    attempts.forEach(row => {
      if (!row.topic) return;
      
      if (!topicPerformance[row.topic]) {
        topicPerformance[row.topic] = { total: 0, correct: 0, questions: [] };
      }
      
      topicPerformance[row.topic].total++;
      topicPerformance[row.topic].questions.push({
        question: row.question_text,
        correct: answers[row.question_bank_id] === row.correct_answer,
        difficulty: row.difficulty
      });
      
      if (answers[row.question_bank_id] === row.correct_answer) {
        topicPerformance[row.topic].correct++;
      }
    });

    const parseAIStudyPlan = (text) => {
      if (!text) return null;
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;
      try {
        return JSON.parse(jsonMatch[0]);
      } catch (parseError) {
        console.warn('Unable to parse AI JSON response:', parseError.message);
        console.warn('AI response preview:', text.slice(0, 800));
        return null;
      }
    };

    const normalizeStudyPlanObject = (candidate) => {
      if (!candidate || typeof candidate !== 'object') return null;
      if (candidate.study_plan && typeof candidate.study_plan === 'object') return candidate;
      return { study_plan: candidate };
    };

    const topicDetails = Object.entries(topicPerformance).map(([topic, perf]) => {
      const accuracy = perf.total ? Math.round((perf.correct / perf.total) * 100) : 0;
      const difficulties = perf.questions.map(q => `${q.difficulty || 'medium'}:${q.correct ? 'correct' : 'wrong'}`).join(', ');
      return `${topic}: ${perf.correct}/${perf.total} correct (${accuracy}%), difficulties: ${difficulties}`;
    }).join('\n');

    // Generate study plan using Claude / Gemini
    const prompt = `You are an expert exam coach. Use the actual topic names and performance data to create an actionable study plan. If the exam covers DSA topics, recommend the exact subtopics, practice tasks, and resources that a student should focus on to improve.

Exam: ${attempt.exam_title}
Score: ${attempt.score}/${attempt.total_marks} (${Math.round((attempt.score / attempt.total_marks) * 100)}%)
ATI Score: ${attempt.ati_score}

Topic Performance:
${topicDetails}

Generate only valid JSON with this structure:
{
  "study_plan": {
    "overall_assessment": "Brief assessment of performance",
    "weak_areas": ["topics needing improvement"],
    "strong_areas": ["topics with good performance"],
    "recommendations": [
      {
        "topic": "topic name",
        "priority": "high|medium|low",
        "current_accuracy": 60,
        "target_accuracy": 80,
        "study_time_hours": 5,
        "focus_concepts": ["exact concepts to practice"],
        "resources": ["specific study resources"],
        "practice_exercises": ["specific practice tasks"]
      }
    ],
    "timeline": "2-4 week study timeline",
    "next_steps": ["immediate next steps"],
    "daily_plan": [
      {
        "day": "Day 1",
        "focus": "topic or objective",
        "tasks": ["task 1", "task 2", "task 3"]
      }
    ]
  }
}

Do not include any explanatory text outside the JSON object.`;

    let studyPlan = null;
    try {
      const aiResponse = await callClaude(prompt, 2000);
      if (aiResponse) {
        studyPlan = normalizeStudyPlanObject(parseAIStudyPlan(aiResponse));
      }
    } catch (error) {
      console.error('Failed to generate AI study plan:', error);
    }

    // Fallback study plan if AI fails
    if (!studyPlan) {
      const weakTopics = Object.entries(topicPerformance)
        .filter(([_, perf]) => (perf.correct / perf.total) < 0.6)
        .map(([topic]) => topic);
      const strongTopics = Object.entries(topicPerformance)
        .filter(([_, perf]) => (perf.correct / perf.total) >= 0.8)
        .map(([topic]) => topic);

      studyPlan = {
        study_plan: {
          overall_assessment: `Your score of ${Math.round((attempt.score / attempt.total_marks) * 100)}% indicates that ${weakTopics.length ? `you should focus on ${weakTopics.join(', ')}` : 'you should reinforce key areas'}.`,
          weak_areas: weakTopics,
          strong_areas: strongTopics,
          recommendations: Object.entries(topicPerformance).map(([topic, perf]) => {
            const accuracy = perf.total ? Math.round((perf.correct / perf.total) * 100) : 0;
            const priority = accuracy < 60 ? 'high' : accuracy < 80 ? 'medium' : 'low';
            return {
              topic,
              priority,
              current_accuracy: accuracy,
              target_accuracy: accuracy < 60 ? 75 : accuracy < 80 ? 85 : 95,
              study_time_hours: accuracy < 60 ? 4 : accuracy < 80 ? 3 : 2,
              focus_concepts: [`Review core ${topic} concepts`, `Practice ${topic} question patterns`],
              resources: ['Class notes', 'Topic-specific exercises', 'Online tutorials'],
              practice_exercises: ['Redo missed problems', 'Solve 5 focused questions', 'Summarize key ideas']
            };
          }),
          timeline: 'Spend one week on weak topics, then two weeks on mixed revision and practice.',
          next_steps: [
            `Start with ${weakTopics[0] || 'your weakest topic'} and rebuild fundamentals`,
            'Practice similar questions under timed conditions',
            'Review mistakes and revisit problem-solving strategies'
          ],
          daily_plan: [
            { day: 'Day 1', focus: weakTopics[0] || 'Core fundamentals', tasks: ['Read concept notes', 'Solve 5 example problems', 'Review errors'] },
            { day: 'Day 2', focus: weakTopics[1] || 'Concept practice', tasks: ['Do 5 practice questions', 'Compare solution methods', 'Summarize key formulas'] },
            { day: 'Day 3', focus: 'Problem-solving', tasks: ['Work on mixed problems', 'Time yourself', 'Fix common mistakes'] },
            { day: 'Day 4', focus: strongTopics[0] || 'Strength reinforcement', tasks: ['Solve 5 challenge questions', 'Check accuracy', 'Review shortcuts'] },
            { day: 'Day 5', focus: 'Final review', tasks: ['Take a short quiz', 'Analyze errors', 'Plan next revision cycle'] }
          ]
        }
      };
    }

    // Save study plan to database
    await pool.query(
      'UPDATE ai_assessments SET study_plan = ? WHERE attempt_id = ?',
      [JSON.stringify(studyPlan.study_plan), attemptId]
    );

    res.json(studyPlan);
  } catch (error) {
    console.error('Error generating study plan:', error);
    res.status(500).json({ error: error.message });
  }
};

export const getAIReport = async (req, res) => {
  const { attemptId } = req.params;
  try {
    const [reports] = await pool.query('SELECT * FROM ai_assessments WHERE attempt_id = ?', [attemptId]);
    if (reports.length === 0) return res.status(404).json({ error: 'Report not found' });
    res.json(reports[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const saveAIReport = async (req, res) => {
  const { attemptId } = req.params;
  const { risk_score, anomaly_detected, cheat_pattern_report, study_plan } = req.body;
  try {
    const serializedCheatPattern = cheat_pattern_report === undefined ? null : JSON.stringify(cheat_pattern_report);
    const serializedStudyPlan = study_plan === undefined ? null : JSON.stringify(study_plan);

    await pool.query(
      `INSERT INTO ai_assessments (attempt_id, risk_score, anomaly_detected, cheat_pattern_report, study_plan) 
       VALUES (?, ?, ?, ?, ?) 
       ON DUPLICATE KEY UPDATE 
       risk_score = COALESCE(VALUES(risk_score), risk_score), 
       anomaly_detected = COALESCE(VALUES(anomaly_detected), anomaly_detected), 
       cheat_pattern_report = COALESCE(VALUES(cheat_pattern_report), cheat_pattern_report), 
       study_plan = COALESCE(VALUES(study_plan), study_plan)`,
      [attemptId, risk_score ?? null, anomaly_detected ?? null, serializedCheatPattern, serializedStudyPlan]
    );
    res.status(201).json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
