# Project Synopsis — CivicLens Ahmedabad

**Title:** CivicLens Ahmedabad: AI-Based Civic Issue Detection and Complaint
Management System

**Submitted by:** Rakshit Panchal, MCA Final Year, LJ University, Ahmedabad

## Problem statement

Civic issues in Ahmedabad — potholes, garbage accumulation, waterlogging and
broken streetlights — are reported slowly and inconsistently. Citizens often
do not know which department to approach or how to describe the problem, and
authorities receive unstructured complaints without photographs, exact
locations or any sense of urgency. As a result, genuine safety hazards wait in
the same queue as minor issues, and there is no public view of what has been
reported or resolved in an area.

## Objectives

1. Automatically classify a citizen-uploaded street photograph into a civic
   issue category (pothole, garbage, waterlogging, broken streetlight, other)
   using a trained image-classification model.
2. Estimate the severity (1–5) of each issue so urgent hazards can be
   prioritised over minor ones.
3. Capture the issue location (GPS/manual coordinates) and display all reports
   on an interactive map of Ahmedabad.
4. Generate a ready-to-submit complaint draft addressed to the Ahmedabad
   Municipal Corporation from the detected issue, location and severity.
5. Provide two sides separated by login and role: a social-media-style
   citizen side (citizen account login, guest browsing, issue feed + map,
   easy reporting, "I see this too" support, comments, My Reports
   tracking — no dashboard) and an authority side (secret admin login
   from the same login screen; dashboard with priority queue, analytics,
   triage and CSV export, enforced server-side) with status tracking
   (Reported → In progress → Resolved), presented as a mobile app
   (installable PWA).

## Modules

1. **Image classification module** — transfer-learning (MobileNetV2) or
   scikit-learn model trained on labelled street photographs; returns category
   and confidence. A clearly-labelled heuristic baseline keeps the system
   runnable before training.
2. **Severity scoring module** — explainable rule combining issue type, model
   confidence and affected-area estimate.
3. **Report management module** — REST API and database for creating, listing,
   filtering, updating and deleting reports with uploaded photographs.
4. **Map module** — Leaflet/OpenStreetMap view with category-coloured pins.
5. **Complaint generation module** — template-based formal complaint text with
   copy/download.
6. **Dashboard & analytics module** — category/status/severity charts and
   summary statistics.
7. **Authentication & mobile app module** — citizen registration/login
   (email or mobile, PBKDF2-hashed passwords, signed tokens), secret
   authority login with server-side role enforcement, guest browsing,
   and a mobile-first PWA shell (bottom tab bar, installable, offline
   app shell).
8. **Triage module (v2)** — duplicate/nearby-report detection, priority
   queue with SLA ageing and overdue flags, area/ward analytics and
   hotspots, status-change history, CSV export, image-quality warnings,
   offline draft saving, and admin sort/filter triage.

## Scope

- In scope: five issue categories, single-city (Ahmedabad) deployment,
  photo-based reporting, severity estimation, map visualisation, complaint
  drafting, status tracking.
- Out of scope: direct integration with AMC's internal systems, automatic
  dispatch of work crews, video analysis, and multi-city deployment. The
  complaint is a draft for the citizen to submit through official channels.

## Technology stack

Python, FastAPI, SQLite/SQLAlchemy, scikit-learn / PyTorch (MobileNetV2),
React + Vite, Leaflet/OpenStreetMap, REST APIs, Git/GitHub.

## Comparison with existing systems

Civic issue reporting already exists in practice. The contribution of
CivicLens is not digitising complaint submission — it is adding AI-based
classification and prioritisation on top of it.

| Feature | AMC Seva (Ahmedabad 311) | Swachhata-MoHUA | SeeClickFix | **CivicLens Ahmedabad** |
|---|---|---|---|---|
| Operator | Ahmedabad Municipal Corporation | Govt. of India (MoHUA) | CivicPlus (used by cities abroad) | This project |
| Report with photo | Yes | Yes | Yes | Yes |
| Location capture | GPS | GPS + landmark | Map pin / address | Map click, pin drag, place search, GPS |
| Category selection | Manual (citizen picks) | Manual (fixed sanitation categories) | Manual (citizen picks) | **Automatic — AI classifies the photo** |
| AI confidence shown | No | No | No | **Yes, with per-class probabilities** |
| Severity / priority score | No | No | No | **Yes, explainable 1–5 score** |
| Formal complaint draft | No | No | No | **Auto-generated, copy/download** |
| Status tracking | Yes | Yes (push updates) | Yes | Yes (pending / in progress / resolved) |
| Analytics dashboard | Internal to AMC | Internal to authorities | Internal to city | **Built in: category, status, severity charts + map** |
| Direct routing to officials | Yes | Yes (ward inspector) | Yes | No — draft for citizen to submit via official channels |

**Research gap / justification:** Existing systems require the citizen to
correctly identify and categorise the problem, and treat every complaint as
equally urgent. Mis-categorisation causes wrong routing and delays, and
without prioritisation, minor issues can be handled before dangerous ones
(e.g. a deep pothole on a main road). CivicLens addresses this by
automatically classifying the issue from the photograph, estimating its
severity, and presenting authorities with a prioritised, map-based view.
AMC's own move towards an AI-powered, photo-based complaint system
(reported in 2026) validates that this direction is where civic grievance
handling is heading.

## Current results (measured, December 2026)

A bootstrap model was trained on 1,500 openly-licensed public images
(Kaggle Road Issues Detection Dataset, MIT; Zenodo Normal-Pothole-dataset,
CC BY 4.0 — provenance in `data/SOURCES.md`), 500 per class with an 80/20
stratified split. The scikit-learn RandomForest classifier covers three of
the five categories — **pothole, garbage and other** — because no
openly-licensed public dataset was found for waterlogging or broken
streetlights; those classes remain available for manual correction pending
local photo collection. On 300 held-out validation images it measured
**91% accuracy (macro F1 0.91)**: pothole P/R/F1 1.00/1.00/1.00, garbage
0.86/0.87/0.87, other 0.87/0.86/0.86, with garbage↔other as the main
confusion. These numbers come from public, non-Ahmedabad data with possible
source-style leakage between class datasets, so they are an upper bound for
the bootstrap setup, not a field-accuracy claim; re-measurement on locally
collected Ahmedabad photos is planned. Full detail: `docs/MODEL_RESULTS.md`.

## Expected outcome

A working web application where a citizen can report a civic issue in under a
minute with just a photograph, receive an AI classification with severity and
a ready complaint draft, and where authorities get a prioritised, map-based
view of reported issues — demonstrating applied computer vision for public good.
