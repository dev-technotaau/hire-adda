-- Candidate Premium's career-stage features (27 Nov 2026;
-- docs/candidate-career-stage/STAGE-FEATURES.md §9.1): five groups join the
-- plan as features, each checked by its own key (config/stage-features.ts),
-- listed after the matching features on its plan card, plan page, checkout
-- and comparisons. The price stays the same. Entitlements read features live
-- from PlanFeature, so every current holder gets them at once; seed-plans.ts
-- carries the same rows for fresh databases. A no-op where the plan doesn't
-- exist, and idempotent on (planId, key); a super admin's own wording is
-- never overwritten.

INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "description", "kind", "included", "displayOrder")
SELECT gen_random_uuid()::text, p."id", f."key", f."label", f."description", 'BOOLEAN'::"PlanFeatureKind", true, f."displayOrder"
FROM "Plan" p
CROSS JOIN (
  VALUES
    (
      'feature.candidate_fresher_toolkit',
      'Fresher toolkit',
      'The skills that open the most entry-level jobs near you, a project to prove each one with the resume line once done, your standing among freshers who applied, and interview prep for a first job with a "tell me about yourself" draft made from your profile.',
      8
    ),
    (
      'feature.candidate_career_toolkit',
      'Career-move toolkit',
      'Each job''s pay against your current CTC, the next-level roles you''re one step from and the step that gets you there, and your standing among applicants with similar years.',
      9
    ),
    (
      'feature.candidate_stage_alerts',
      'Stage alerts',
      'Alerts within the hour when a walk-in drive opens near you, a job takes your notice period, or a new job is open to your degree and batch. Your quiet hours still apply.',
      11
    ),
    (
      'feature.candidate_pay_insights',
      'Pay insights',
      'What your role and level pay in your city and across India, by company size, and where your own pay sits, each from at least 20 jobs that state their pay.',
      12
    ),
    (
      'feature.candidate_anonymous_profile',
      'Anonymous profile',
      'Employers see your experience and skills but not your name, photo, current company or contact details until you accept their request to connect. Employers you applied to see you as before.',
      13
    )
) AS f ("key", "label", "description", "displayOrder")
WHERE p."code" = 'CAND_PREMIUM'
ON CONFLICT ("planId", "key") DO NOTHING;
