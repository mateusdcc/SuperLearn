import type { CaseDefinition } from "@/types/investigation";

export const BUILTIN_CASES: CaseDefinition[] = [
  {
    id: "case-bipolarity-architecture",
    title: "The Architecture of Bipolarity",
    subtitle: "Spectrum Boundaries, Circadian Clocks, Kindling & Lithium",
    discipline: "Psychiatry & Translational Neuroscience",
    thesisQuestion:
      "Why is bipolarity neurobiologically and clinically distinct from unipolar depression despite overlapping depressive episodes — and how do circadian dysregulation, kindling dynamics, and GSK-3β signaling explain both SSRI-induced affective switching and lithium's unique mood-stabilizing profile?",
    suggestedQueries: [
      "Bipolar disorder",
      "Lithium pharmacology GSK-3beta",
      "Circadian rhythm bipolar disorder CLOCK BMAL1",
      "Kindling model neuroprogression bipolar",
    ],
    subgoals: [
      {
        id: "sg-bip-1",
        code: "SG-01",
        title: "Spectrum & Diagnostic Boundaries",
        description:
          "Differentiate Bipolar I, Bipolar II, Cyclothymia, mixed features, and bipolar depression vs unipolar MDD (duration, impairment, psychosis, misdiagnosis cues).",
        hintQuery: "Bipolar disorder",
        completed: false,
      },
      {
        id: "sg-bip-2",
        code: "SG-02",
        title: "Genetics, Fronto-Limbic Circuits & Kindling",
        description:
          "Map high polygenic heritability (~70–85%, CACNA1C/ANK3), PFC–amygdala dysregulation, mitochondrial stress, and Post's kindling / neuroprogression model.",
        hintQuery: "Kindling model",
        completed: false,
      },
      {
        id: "sg-bip-3",
        code: "SG-03",
        title: "Circadian Clocks & Social Zeitgebers",
        description:
          "Trace how SCN / CLOCK-BMAL1 disruption and sleep deprivation trigger manic switches, and why Interpersonal and Social Rhythm Therapy stabilizes relapse.",
        hintQuery: "Circadian rhythm",
        completed: false,
      },
      {
        id: "sg-bip-4",
        code: "SG-04",
        title: "Pharmacology Paradoxes: Lithium vs SSRIs",
        description:
          "Explain unopposed SSRI switch/rapid-cycling risk, lithium's GSK-3β / inositol / BDNF neuroprotection and anti-suicide evidence, and polarity differences with lamotrigine and valproate.",
        hintQuery: "Lithium (medication)",
        completed: false,
      },
    ],
    starterGoals: [
      {
        id: "goal-bip-1",
        title: "Differ Hypomania and Mania",
        items: [
          {
            id: "gi-1",
            text: "Clinically, what are the methods",
            completed: false,
          },
          {
            id: "gi-2",
            text: "What differs in how the brain acts",
            completed: false,
          },
          {
            id: "gi-3",
            text: "Main actors",
            completed: false,
          },
        ],
      },
    ],
    starterGroups: [
      {
        id: "grp-bip-spectrum",
        title: "Diagnostic Boundaries & Spectrum",
        color: "sky",
        x: 40,
        y: 64,
        width: 876,
        height: 492,
        subgoalId: "sg-bip-1",
      },
      {
        id: "grp-bip-mech",
        title: "Circadian Clocks, Kindling & Lithium",
        color: "lavender",
        x: 996,
        y: 64,
        width: 492,
        height: 492,
        subgoalId: "sg-bip-4",
      },
    ],
    starterLayouts: {
      "src-bip-wiki-1": {
        x: 24,
        y: 52,
        width: 440,
        height: 416,
        color: "white",
        groupId: "grp-bip-spectrum",
      },
      "note-bip-1": {
        x: 534,
        y: 52,
        width: 318,
        height: 360,
        color: "sage",
        groupId: "grp-bip-spectrum",
      },
      "src-bip-wiki-2": {
        x: 24,
        y: 52,
        width: 444,
        height: 416,
        color: "white",
        groupId: "grp-bip-mech",
      },
      "goal-bip-1": {
        x: 40,
        y: 604,
        width: 350,
        height: 245,
        color: "yellow",
      },
      "fc-bip-1": {
        x: 430,
        y: 604,
        width: 320,
        height: 256,
        color: "lavender",
      },
    },
    starterFlashcards: [
      {
        id: "fc-bip-1",
        title: "Spectrum & Lithium Recall",
        category: "Diagnosis",
        activeIndex: 0,
        cards: [
          {
            id: "card-bip-1",
            front: "Minimum duration & defining boundary separating Bipolar I Mania from Bipolar II Hypomania?",
            back: "Mania: >= 7 days (or any duration requiring hospitalization / involving psychosis) with marked functional impairment. Hypomania: >= 4 days with observable change in functioning, no psychosis, and no hospitalization.",
            mastered: false,
            reviews: 0,
            createdAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "card-bip-2",
            front: "Why is unopposed SSRI monotherapy dangerous in undiagnosed bipolar depression?",
            back: "Without a mood stabilizer, SSRIs can precipitate treatment-emergent affective switch (TEAS) into mania/hypomania, agitated mixed features, and acceleration into rapid cycling.",
            mastered: false,
            reviews: 0,
            createdAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "card-bip-3",
            front: "Primary intracellular pathways explaining lithium's mood-stabilizing & neuroprotective effects?",
            back: "Direct/indirect GSK-3beta inhibition (modulating Wnt & circadian clock stability), inositol monophosphatase (IMPase) inhibition, and BDNF/Bcl-2 upregulation.",
            mastered: false,
            reviews: 0,
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    ],
    starterSources: [
      {
        id: "src-bip-wiki-1",
        title: "Bipolar disorder",
        url: "https://en.wikipedia.org/wiki/Bipolar_disorder",
        domain: "en.wikipedia.org",
        sourceKind: "wikipedia",
        excerpt:
          "Bipolar disorder is a mental disorder characterized by alternating periods of depression and abnormally elevated mood (mania or hypomania).",
        markdown: `**Bipolar disorder** is a mood disorder characterized by recurring periods of [depression](https://en.wikipedia.org/wiki/Major_depressive_episode) and abnormally elevated, expansive, or irritable mood known as [mania](https://en.wikipedia.org/wiki/Mania) or [hypomania](https://en.wikipedia.org/wiki/Hypomania).

## Core Spectrum Subtypes
- **[Bipolar I disorder](https://en.wikipedia.org/wiki/Bipolar_I_disorder):** Defined by at least one full manic episode (≥7 days, or any duration requiring hospitalization or involving [psychosis](https://en.wikipedia.org/wiki/Psychosis)). Major depressive episodes are common but not strictly required for diagnosis.
- **[Bipolar II disorder](https://en.wikipedia.org/wiki/Bipolar_II_disorder):** Requires at least one hypomanic episode (≥4 days, observable change in functioning without marked impairment or psychosis) *and* at least one major depressive episode, with no history of full mania.
- **[Cyclothymia](https://en.wikipedia.org/wiki/Cyclothymia):** Chronic fluctuating subthreshold hypomanic and depressive symptoms lasting ≥2 years.

## Neurobiology & Circadian Leads
Heritability estimates from twin studies range around 70–85%, involving polygenic risk variants such as [CACNA1C](https://en.wikipedia.org/wiki/CACNA1C) and [ANK3](https://en.wikipedia.org/wiki/ANK3). Strong evidence links mood episodes to [circadian rhythm](https://en.wikipedia.org/wiki/Circadian_rhythm) instability, the [suprachiasmatic nucleus](https://en.wikipedia.org/wiki/Suprachiasmatic_nucleus), and stress sensitization via the [kindling model](https://en.wikipedia.org/wiki/Kindling_model).

> **Spatial Tip:** Click *any* blue link above to fetch the real Wikipedia article and spawn a connected Browser Card right on this canvas. Highlight any passage and press \`E\` to extract it into a note!`,
        wordCount: 196,
        clippedAt: new Date().toISOString(),
        linkedSubgoalIds: ["sg-bip-1", "sg-bip-2"],
        pinnedToCanvas: true,
        outboundLinks: [
          { title: "Mania", url: "https://en.wikipedia.org/wiki/Mania" },
          { title: "Hypomania", url: "https://en.wikipedia.org/wiki/Hypomania" },
          { title: "Bipolar I disorder", url: "https://en.wikipedia.org/wiki/Bipolar_I_disorder" },
          { title: "Bipolar II disorder", url: "https://en.wikipedia.org/wiki/Bipolar_II_disorder" },
          { title: "Circadian rhythm", url: "https://en.wikipedia.org/wiki/Circadian_rhythm" },
          { title: "Kindling model", url: "https://en.wikipedia.org/wiki/Kindling_model" },
        ],
      },
      {
        id: "src-bip-wiki-2",
        title: "Lithium & Mood Stabilizers",
        url: "https://en.wikipedia.org/wiki/Lithium_(medication)",
        domain: "en.wikipedia.org",
        sourceKind: "wikipedia",
        excerpt:
          "Lithium salts remain the benchmark mood stabilizer via GSK-3β inhibition, inositol depletion, circadian modulation, and anti-suicidal efficacy.",
        markdown: `[Lithium (medication)](https://en.wikipedia.org/wiki/Lithium_(medication)) is the foundational mood stabilizer for bipolar disorder, effective in acute mania, long-term relapse prophylaxis, and uniquely associated with reduced [suicide](https://en.wikipedia.org/wiki/Suicide_prevention) mortality.

## Leading Intracellular Mechanisms
- **GSK-3β Inhibition:** Lithium directly and indirectly inhibits [Glycogen synthase kinase 3](https://en.wikipedia.org/wiki/Glycogen_synthase_kinase_3), influencing Wnt signaling, synaptic plasticity, and circadian clock gene stability.
- **Inositol Depletion:** Inhibits inositol monophosphatase (IMPase), dampening overactive phosphoinositide signaling.
- **Neuroprotection:** Upregulates [BDNF](https://en.wikipedia.org/wiki/Brain-derived_neurotrophic_factor) and Bcl-2, countering episode-related gray-matter loss.

## Polarity & Safety Constraints
- Narrow therapeutic serum window (~0.6–1.2 mEq/L); requires renal and thyroid monitoring and caution with [NSAIDs](https://en.wikipedia.org/wiki/Nonsteroidal_anti-inflammatory_drug) or dehydration.
- Compare with [Valproate](https://en.wikipedia.org/wiki/Valproate) (anti-manic), [Lamotrigine](https://en.wikipedia.org/wiki/Lamotrigine) (depressive relapse prophylaxis), and [Interpersonal and social rhythm therapy](https://en.wikipedia.org/wiki/Interpersonal_and_social_rhythm_therapy).`,
        wordCount: 152,
        clippedAt: new Date().toISOString(),
        linkedSubgoalIds: ["sg-bip-3", "sg-bip-4"],
        pinnedToCanvas: true,
        outboundLinks: [
          { title: "Lithium (medication)", url: "https://en.wikipedia.org/wiki/Lithium_(medication)" },
          { title: "Glycogen synthase kinase 3", url: "https://en.wikipedia.org/wiki/Glycogen_synthase_kinase_3" },
          { title: "Lamotrigine", url: "https://en.wikipedia.org/wiki/Lamotrigine" },
          { title: "Valproate", url: "https://en.wikipedia.org/wiki/Valproate" },
          { title: "Interpersonal and social rhythm therapy", url: "https://en.wikipedia.org/wiki/Interpersonal_and_social_rhythm_therapy" },
        ],
      },
    ],
    starterNotes: [
      {
        id: "note-bip-1",
        title: "Unipolar vs Bipolar Clues",
        html: `<p><mark>Hypomania often feels productive and ego-syntonic</mark>, so Bipolar II patients seek care during depressive episodes and get misdiagnosed with MDD.</p><ul><li><p><strong>Key screeners:</strong> family bipolar history, onset &lt;25, hypersomnia, decreased <em>need</em> for sleep (not tired insomnia), agitated mixed states.</p></li><li><p><strong>Press <code>/</code> to open more Wikipedia or arXiv papers</strong> directly onto this canvas, and <code>G</code> to group related cards.</p></li></ul>`,
        plainText:
          "Hypomania often feels productive and ego-syntonic, so Bipolar II patients seek care during depressive episodes and get misdiagnosed with MDD. Key screeners: family bipolar history, onset <25, hypersomnia, decreased need for sleep, agitated mixed states.",
        tags: ["diagnosis", "spectrum"],
        linkedSubgoalId: "sg-bip-1",
        citedSourceIds: ["src-bip-wiki-1"],
        pinnedToCanvas: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    starterEdges: [
      {
        id: "edge-bip-1",
        source: "src-bip-wiki-1",
        target: "note-bip-1",
        kind: "CITES",
        label: "distills",
      },
      {
        id: "edge-bip-2",
        source: "note-bip-1",
        target: "src-bip-wiki-2",
        kind: "DERIVES",
        label: "stabilized by",
      },
      {
        id: "edge-bip-3",
        source: "goal-bip-1",
        sourceHandle: "item-right-gi-1",
        target: "note-bip-1",
        kind: "SUPPORTS",
        label: "Clinically, what are the methods",
      },
    ],
  },
  {
    id: "case-determinant-paradox",
    title: "The Determinant Paradox",
    subtitle: "Signed Volume, Exterior Algebra & Numerical Collapse",
    discipline: "Linear Algebra & Numerical Analysis",
    thesisQuestion:
      "Why is the determinant uniquely forced by multilinearity, alternation, and normalization — and how can a matrix preserve exact unit volume (det = 1) while being catastrophically close to singular?",
    suggestedQueries: [
      "determinant exterior algebra alternating multilinear form",
      "matrix determinant lemma rank one update proof",
      "determinant poor measure of singularity condition number",
      "characteristic polynomial elementary symmetric polynomials eigenvalues",
    ],
    subgoals: [
      {
        id: "sg-det-1",
        code: "SG-01",
        title: "Axiomatic Uniqueness & Signed Volume",
        description:
          "Prove why alternating + multilinear + det(I)=1 uniquely determines the Leibniz sum and oriented n-volume scaling.",
        hintQuery: "determinant alternating multilinear unique Leibniz formula",
        completed: false,
      },
      {
        id: "sg-det-2",
        code: "SG-02",
        title: "Exterior Algebra (ΛⁿV) & Multiplicativity",
        description:
          "Connect det(T) to the induced scalar operator Λⁿ(T) on the 1-D top exterior power to prove det(AB) = det(A)det(B) coordinate-free.",
        hintQuery: "exterior algebra top exterior power determinant functoriality",
        completed: false,
      },
      {
        id: "sg-det-3",
        code: "SG-03",
        title: "Spectral Invariants & Rank-1 Perturbations",
        description:
          "Explain non-additivity det(A+B) ≠ det(A)+det(B), derive the Matrix Determinant Lemma det(A+uvᵀ), and link det(λI-A) to principal minors.",
        hintQuery: "matrix determinant lemma characteristic polynomial principal minors",
        completed: false,
      },
      {
        id: "sg-det-4",
        code: "SG-04",
        title: "The Numerical Crime: det(A)=1 yet Ill-Conditioned",
        description:
          "Construct an explicit unit-determinant matrix family whose condition number κ(A) → ∞, and contrast det(A) with singular values σ_min / σ_max.",
        hintQuery: "condition number singular values determinant near singular matrix",
        completed: false,
      },
    ],
    starterSources: [
      {
        id: "src-det-primary-1",
        title: "Case File Exhibit A: The Three Determinant Axioms & Exterior Power",
        url: "https://en.wikipedia.org/wiki/Determinant",
        domain: "superlearn.dossier",
        sourceKind: "primary",
        excerpt:
          "A determinant is uniquely characterized as the alternating multilinear form D: (Rⁿ)ⁿ → R satisfying D(I) = 1, equivalently the scalar action of Λⁿ(T) on the 1-D space Λⁿ(V).",
        markdown: `# Exhibit A — Axiomatic & Coordinate-Free Determinant

## 1. The Three Defining Axioms
For column vectors $v_1, \\dots, v_n \\in \\mathbb{R}^n$, the determinant $\\det: (\\mathbb{R}^n)^n \\to \\mathbb{R}$ is the **unique** function satisfying:

1. **Multilinearity** in each column separately.
2. **Alternating**: if $v_i = v_j$ for $i \\neq j$, then $\\det(\\dots, v_i, \\dots, v_j, \\dots) = 0$.
3. **Normalization**: $\\det(e_1, \\dots, e_n) = 1$.

> **Investigative Lead:** Notice that swapping two columns flips the sign because expanding $\\det(\\dots, u+v, \\dots, u+v, \\dots) = 0$ by multilinearity gives $\\det(\\dots, u, \\dots, v, \\dots) + \\det(\\dots, v, \\dots, u, \\dots) = 0$.

## 2. Top Exterior Power $\\Lambda^n(V)$
Because $\\dim \\Lambda^n(V) = \\binom{n}{n} = 1$, every linear map $T: V \\to V$ induces an endomorphism $\\Lambda^n(T)$ on a 1-dimensional line:

$$\\Lambda^n(T)(v_1 \\wedge \\dots \\wedge v_n) = T(v_1) \\wedge \\dots \\wedge T(v_n) = \\det(T)\\,(v_1 \\wedge \\dots \\wedge v_n)$$

*Use the live Web Research panel on the left to clip additional Wikipedia, arXiv, and web sources on SVD conditioning, Matrix Determinant Lemma, and characteristic polynomials!*`,
        wordCount: 162,
        clippedAt: new Date().toISOString(),
        linkedSubgoalIds: ["sg-det-1", "sg-det-2"],
        pinnedToCanvas: true,
      },
      {
        id: "src-det-primary-2",
        title: "Case File Exhibit B: Matrix Determinant Lemma & Numerical Trap",
        url: "https://en.wikipedia.org/wiki/Matrix_determinant_lemma",
        domain: "superlearn.dossier",
        sourceKind: "primary",
        excerpt:
          "Rank-1 updates obey det(A + uvᵀ) = det(A)(1 + vᵀA⁻¹u). Meanwhile, det(A) = Π σᵢ cannot distinguish well-conditioned scaling from ill-conditioned volume-preserving shears.",
        markdown: `# Exhibit B — Perturbations & Numerical Ill-Conditioning

## 1. Sylvester's Identity & Matrix Determinant Lemma
For invertible $A \\in \\mathbb{R}^{n \\times n}$ and vectors $u, v \\in \\mathbb{R}^n$:

$$\\det(A + uv^T) = \\det(A)\\det(I + A^{-1}uv^T) = \\det(A)\\,(1 + v^T A^{-1} u)$$

Why? Because by **Sylvester's determinant identity**, $\\det(I_n + XY) = \\det(I_m + YX)$. Setting $X = A^{-1}u \\in \\mathbb{R}^{n\\times 1}$ and $Y = v^T \\in \\mathbb{R}^{1\\times n}$ collapses an $n\\times n$ determinant into a $1\\times 1$ scalar!

## 2. Singular Values vs Determinant
From the SVD $A = U \\Sigma V^T$:

$$|\\det(A)| = \\prod_{i=1}^{n} \\sigma_i, \\qquad \\kappa_2(A) = \\frac{\\sigma_{\\max}}{\\sigma_{\\min}}$$

> **Red Flag to Investigate:** Product of singular values can stay $1$ while their **ratio** explodes to $\\infty$. Search arXiv & Wikipedia for *condition number* and *principal minors* to complete your proof!`,
        wordCount: 145,
        clippedAt: new Date().toISOString(),
        linkedSubgoalIds: ["sg-det-3", "sg-det-4"],
        pinnedToCanvas: true,
      },
    ],
    starterNotes: [
      {
        id: "note-det-1",
        title: "Determinant Proof Sketch",
        html: `<p><mark>Key arguments and examples in my own words.</mark></p><ul><li><p><strong>Geometric core:</strong> <code>|det(A)|</code> scales oriented n-volume; sign flips under reflection.</p></li><li><p><strong>Singularity trap:</strong> Construct <code>A(ε) = diag(ε, 1/ε)</code> with <code>det = 1</code> yet unbounded <code>κ₂ = 1/ε²</code>, contrasted with <code>0.1·I₁₀₀</code>.</p></li><li><p><strong>Exterior algebra:</strong> Because <code>Λⁿ(V)</code> is 1-dimensional, <code>Λⁿ(S∘T) = Λⁿ(S)∘Λⁿ(T)</code> proves multiplicativity coordinate-free.</p></li></ul>`,
        plainText:
          "Key arguments and examples in my own words. Geometric core: |det(A)| scales oriented n-volume; sign flips under reflection. Singularity trap: A(ε) = diag(ε, 1/ε) with det = 1 yet κ₂ = 1/ε², contrasted with 0.1·I₁₀₀. Exterior algebra: Λⁿ(V) is 1-dimensional so Λⁿ(S∘T) = Λⁿ(S)∘Λⁿ(T) proves multiplicativity coordinate-free.",
        tags: ["synthesis", "proof-sketch"],
        linkedSubgoalId: "sg-det-1",
        citedSourceIds: ["src-det-primary-1"],
        pinnedToCanvas: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    starterEdges: [
      {
        id: "edge-det-1",
        source: "src-det-primary-1",
        target: "sg-det-1",
        kind: "SUPPORTS",
        label: "Axioms",
      },
      {
        id: "edge-det-2",
        source: "src-det-primary-1",
        target: "sg-det-2",
        kind: "DERIVES",
        label: "Λⁿ(V)",
      },
      {
        id: "edge-det-3",
        source: "src-det-primary-2",
        target: "sg-det-4",
        kind: "CONTRADICTS",
        label: "det ≠ κ(A)",
      },
      {
        id: "edge-det-4",
        source: "note-det-1",
        target: "src-det-primary-1",
        kind: "CITES",
        label: "Distills",
      },
      {
        id: "edge-det-5",
        source: "note-det-1",
        target: "thesis-root",
        kind: "PROVES",
        label: "Draft Thesis",
      },
    ],
  },
  {
    id: "case-entropy-deception",
    title: "The Entropy Deception",
    subtitle: "Shannon Bits, KL Asymmetry & Landauer's Thermodynamic Bill",
    discipline: "Information Theory & Statistical Physics",
    thesisQuestion:
      "Is Shannon entropy merely a mathematical coincidence with Boltzmann-Gibbs entropy, or does erasing one bit of information physically force k_B T ln 2 joules of heat into the universe?",
    suggestedQueries: [
      "Landauer principle Maxwell demon information erasure kT ln 2",
      "Shannon source coding theorem Kraft inequality",
      "Kullback Leibler divergence Gibbs inequality asymmetry",
      "Data processing inequality mutual information Markov chain",
    ],
    subgoals: [
      {
        id: "sg-ent-1",
        code: "SG-01",
        title: "Shannon Coding & Kraft's Inequality",
        description:
          "Derive why H(X) = -Σ p(x) log₂ p(x) is the operational lower bound on expected prefix-free code length.",
        hintQuery: "Shannon source coding theorem Kraft inequality Gibbs inequality",
        completed: false,
      },
      {
        id: "sg-ent-2",
        code: "SG-02",
        title: "KL Divergence Asymmetry & Coding Penalty",
        description:
          "Prove D_KL(P || Q) ≥ 0 via Jensen's inequality and interpret it as exact extra bits wasted when encoding P with code optimal for Q.",
        hintQuery: "Kullback Leibler divergence Jensen inequality extra bits",
        completed: false,
      },
      {
        id: "sg-ent-3",
        code: "SG-03",
        title: "Data Processing Inequality & Irreversibility",
        description:
          "Show why no deterministic or noisy post-processing X → Y → Z can ever increase mutual information I(X; Z) ≤ I(X; Y).",
        hintQuery: "data processing inequality mutual information proof",
        completed: false,
      },
      {
        id: "sg-ent-4",
        code: "SG-04",
        title: "Maxwell's Demon & Landauer's Erasure Limit",
        description:
          "Explain why reversible measurement isn't the bottleneck — resetting the Demon's finite memory collapses 2 phase-space states into 1, dissipating ≥ k_B T ln 2.",
        hintQuery: "Bennett Landauer Maxwell demon reversible measurement memory erasure",
        completed: false,
      },
    ],
    starterSources: [
      {
        id: "src-ent-primary-1",
        title: "Case File Exhibit A: Shannon Entropy, Gibbs Inequality & Landauer",
        url: "https://en.wikipedia.org/wiki/Landauer%27s_principle",
        domain: "superlearn.dossier",
        sourceKind: "primary",
        excerpt:
          "Shannon entropy H(X) bounds prefix code lengths; Landauer's principle links logically irreversible 1-bit erasure to minimum heat dissipation k_B T ln 2.",
        markdown: `# Exhibit A — Information & Thermodynamics

## Shannon Entropy & KL Divergence
$$H(X) = -\\sum_x p(x)\\log_2 p(x), \\qquad D_{KL}(P\\|Q) = \\sum_x P(x)\\log_2\\frac{P(x)}{Q(x)} \\ge 0$$

## Landauer's Principle
Erasing 1 bit of information in contact with a thermal reservoir at temperature $T$ requires dissipating at least:

$$Q_{\\min} = k_B T \\ln 2$$

*Use Web Research on the left to pull arXiv papers and Wikipedia entries on Bennett's resolution of Maxwell's Demon and the Data Processing Inequality.*`,
        wordCount: 92,
        clippedAt: new Date().toISOString(),
        linkedSubgoalIds: ["sg-ent-1", "sg-ent-4"],
        pinnedToCanvas: true,
      },
    ],
    starterNotes: [
      {
        id: "note-ent-1",
        title: "Field Note 01: Demon Accounting Ledger",
        html: `<h2>Entropy Accounting</h2><p>Track both <strong>informational</strong> and <strong>thermodynamic</strong> ledgers as you review the sources:</p><ul><li><p>Measurement can be reversible (correlates molecule with memory).</p></li><li><p>Resetting memory is 2-to-1 → shrinks memory phase space → dumps <code>k_B T ln 2</code> heat into bath.</p></li></ul>`,
        plainText:
          "Entropy Accounting. Measurement can be reversible. Resetting memory is 2-to-1 -> shrinks memory phase space -> dumps k_B T ln 2 heat into bath.",
        tags: ["landauer", "synthesis"],
        linkedSubgoalId: "sg-ent-4",
        citedSourceIds: ["src-ent-primary-1"],
        pinnedToCanvas: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    starterEdges: [
      {
        id: "edge-ent-1",
        source: "src-ent-primary-1",
        target: "sg-ent-4",
        kind: "SUPPORTS",
        label: "k_B T ln 2",
      },
      {
        id: "edge-ent-2",
        source: "note-ent-1",
        target: "thesis-root",
        kind: "PROVES",
        label: "Ledger",
      },
    ],
  },
  {
    id: "case-byzantine-conspiracy",
    title: "The Byzantine Fault Conspiracy",
    subtitle: "FLP Impossibility, 3f+1 Quorums & Partial Synchrony",
    discipline: "Distributed Systems & Fault Tolerance",
    thesisQuestion:
      "If FLP proves deterministic consensus is impossible in an asynchronous network with even ONE crash failure, how do production Byzantine protocols like PBFT and HotStuff ever commit safely and live?",
    suggestedQueries: [
      "FLP impossibility theorem bivalent configuration proof",
      "Byzantine generals 3f+1 lower bound quorum intersection",
      "Dwork Lynch Stockmeyer partial synchrony GST PBFT",
      "HotStuff three-phase commit chained BFT responsiveness",
    ],
    subgoals: [
      {
        id: "sg-bft-1",
        code: "SG-01",
        title: "The FLP Impossibility Mechanism",
        description:
          "Understand bivalent configurations and why an adversary delaying one message can keep an asynchronous deterministic protocol undecided forever.",
        hintQuery: "FLP impossibility bivalent configuration asynchronous consensus",
        completed: false,
      },
      {
        id: "sg-bft-2",
        code: "SG-02",
        title: "Why 3f + 1 (Not 2f + 1) Under Asynchrony",
        description:
          "Construct the exact partition scenario where 3f replicas with f Byzantine nodes produce two conflicting quorums that cannot distinguish slow honest nodes from silent faulty ones.",
        hintQuery: "3f+1 Byzantine lower bound quorum intersection split brain",
        completed: false,
      },
      {
        id: "sg-bft-3",
        code: "SG-03",
        title: "Partial Synchrony (GST) & Safety/Liveness Split",
        description:
          "Contrast Safety (never violate even during unbounded asynchrony) vs Liveness (guaranteed after Global Stabilization Time GST).",
        hintQuery: "Dwork Lynch Stockmeyer partial synchrony global stabilization time",
        completed: false,
      },
      {
        id: "sg-bft-4",
        code: "SG-04",
        title: "PBFT / HotStuff Locking & View Change",
        description:
          "Trace why two voting phases (Prepare + Commit / Lock) are needed so a new leader after a view change cannot overwrite a previously committed block.",
        hintQuery: "PBFT prepare commit view change quorum certificate locking",
        completed: false,
      },
    ],
    starterSources: [
      {
        id: "src-bft-primary-1",
        title: "Case File Exhibit A: Quorum Intersection & Partial Synchrony Primer",
        url: "https://en.wikipedia.org/wiki/Byzantine_fault",
        domain: "superlearn.dossier",
        sourceKind: "primary",
        excerpt:
          "With n = 3f + 1 replicas and quorum Q = 2f + 1, any two quorums overlap in at least f + 1 nodes — guaranteeing at least one honest node.",
        markdown: `# Exhibit A — Byzantine Quorums & Partial Synchrony

## Quorum Intersection Arithmetic
For $n = 3f + 1$ replicas and quorum size $Q = 2f + 1$:

$$|Q_1 \\cap Q_2| \\ge 2(2f + 1) - (3f + 1) = f + 1$$

Since at most $f$ nodes are Byzantine, every pair of quorums shares **at least one honest node**.

## Partial Synchrony (DLS 1988)
There exists an unknown **Global Stabilization Time (GST)** after which message delivery delay is bounded by $\\Delta$. Safety holds *before and after* GST; liveness holds *after* GST.`,
        wordCount: 95,
        clippedAt: new Date().toISOString(),
        linkedSubgoalIds: ["sg-bft-2", "sg-bft-3"],
        pinnedToCanvas: true,
      },
    ],
    starterNotes: [
      {
        id: "note-bft-1",
        title: "Field Note 01: Impossibility & Quorum Cheat Sheet",
        html: `<h2>BFT Core Proof Pillars</h2><ul><li><p><strong>Liveness</strong> forces <code>Q ≤ n - f</code> (up to <code>f</code> replicas may stay silent).</p></li><li><p><strong>Safety</strong> requires <code>2Q - n ≥ f + 1</code> → combining gives <code>n ≥ 3f + 1</code>.</p></li><li><p><strong>Two-phase lock:</strong> Before anyone commits, ≥ <code>f + 1</code> honest nodes must lock so view changes carry the value forward.</p></li></ul>`,
        plainText:
          "BFT Core Proof Pillars. Liveness forces Q <= n - f. Safety requires 2Q - n >= f + 1 -> combining gives n >= 3f + 1. Two-phase lock ensures >= f + 1 honest nodes lock before anyone commits.",
        tags: ["quorums", "proof"],
        linkedSubgoalId: "sg-bft-2",
        citedSourceIds: ["src-bft-primary-1"],
        pinnedToCanvas: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    starterEdges: [
      {
        id: "edge-bft-1",
        source: "src-bft-primary-1",
        target: "sg-bft-2",
        kind: "PROVES",
        label: "f+1 overlap",
      },
      {
        id: "edge-bft-2",
        source: "note-bft-1",
        target: "thesis-root",
        kind: "SUPPORTS",
        label: "Refutation",
      },
    ],
  },
];
