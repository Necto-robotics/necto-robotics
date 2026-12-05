/*
	Necto Robotics — Architecture graph data (SINGLE SOURCE OF TRUTH)

	This is the entire content of the Interactive Architecture Explorer. Edit
	HERE to change the graph — add/rename layers or subsystems or rewrite copy.
	explorer.js reads this and renders it via Cytoscape; it knows nothing about
	specific nodes, so you never touch it to change content.

	STRUCTURE
	  layers[]  — the 5 system layers (Cytoscape parent/compound nodes).
	  nodes[]   — subsystems, each belonging to a layer (child nodes).
	  edges[]   — primary data-flow links (kept legible, not exhaustive).

	NODE CONTENT (shown in the side panel on click)
	  label   : short name on the graph
	  summary : one line, shown as the hover tooltip
	  detail  : a short paragraph for the side panel
	  notes[] : bullet points for the side panel

	Facts come from the Necto vault (Engineering/). Say "proposed" for anything
	not yet built, and keep hardware brand and product names out. Copy that
	starts with DRAFT is never shown.
*/
window.NECTO_GRAPH = {

	// --- Layers (parent nodes). `flowOrder` drives the vertical command flow. ---
	layers: [
		{ id: "mission",    index: 1, name: "Mission",              summary: "High-level planning: turns a build model into releasable tasks." },
		{ id: "swarm",      index: 2, name: "Swarm Coordination",   summary: "Decentralized allocation and conflict handling across workers." },
		{ id: "autonomy",   index: 3, name: "Robot Autonomy",       summary: "Per-robot navigation, perception, and manipulation." },
		{ id: "hardware",   index: 4, name: "Hardware",             summary: "Physical compute, sensing, actuation, and power." },
		{ id: "simulation", index: 5, name: "Simulation & Training", summary: "Simulation and offline data that test and train the autonomy stack." }
	],

	// --- Subsystems (child nodes), grouped by layer id. ---
	nodes: [
		// Layer 1 — Mission
		{ id: "dependency-graph",  layer: "mission", label: "Dependency Graph",     summary: "Generates the build-order dependency graph from the model.",
		  detail: "Every build is an Assembly Graph. Each node is a Job (a brick, a subassembly or a structural element) and each edge says what has to come first. A Job becomes buildable once all of its hard incoming edges are satisfied, so the graph itself decides what can be built next.",
		  notes: ["Five edge types: must exist before, load-bearing support, adjacency, soft sequencing and structural hierarchy", "Hyperedges model one part connecting to several at once", "Each node carries its target pose in arena metres and a placement tolerance"] },
		{ id: "build-planning",    layer: "mission", label: "Build Planning",        summary: "Plans the overall assembly sequence and stages.",
		  detail: "The Foreman authors the graph and publishes changes to it as small patches. It owns what the build should be; the workers report what it is. The Foreman never assigns Jobs and never commands motion.",
		  notes: ["Only the Foreman edits the plan; workers only report progress", "Priority favours structural, critical-path Jobs, so blocking work gets done early"] },
		{ id: "instruction-parse", layer: "mission", label: "Foreman Parsing",       summary: "Foreman parses instructions into machine tasks.",
		  detail: "The Foreman turns instruction booklet pages into build steps. A vision-language model reads each page and names every part's type, size and colour, constrained to a fixed vocabulary. Each part is then matched to a catalog entry, and the steps are reviewed before they are imported.",
		  notes: ["Runs offline, before the build, never in the control loop", "Catalog matches are exact, ambiguous or unmatched, and only exact ones go through unreviewed"] },
		{ id: "task-decomposition",layer: "mission", label: "Task Decomposition",    summary: "Breaks the build into discrete buildable tasks.",
		  detail: "Each Job has a type, and the type selects a Recipe: an ordered template of Actions with its own verification and recovery steps. On the worker the Recipe compiles into a behavior tree. An Action is one atomic movement, and the only place motion happens.",
		  notes: ["Recipes reuse smaller Recipes, such as picking a part from a pile", "Graph edges order the Jobs; a Recipe orders the Actions inside one Job"] },

		// Layer 2 — Swarm Coordination
		{ id: "task-allocation",   layer: "swarm", label: "Task Allocation",         summary: "Distributes buildable tasks across available workers.",
		  detail: "Work is pulled, never pushed. Every worker keeps its own copy of the graph, ranks the available Jobs by its own cost, and claims one with a lease. There is no central scheduler.",
		  notes: ["Today the cost is distance; a battery term is planned", "A failed Job re-opens for anyone to claim, and after five attempts it is marked failed"] },
		{ id: "congestion",        layer: "swarm", label: "Congestion Mgmt",         summary: "Keeps the shared workspace from gridlocking.",
		  detail: "In simulation, one shared placement area was the limit: two robots built 1.84× faster than one, and four or six robots stayed level at about 2.14×. Whether to split the available Jobs by area to ease this is still an open question.",
		  notes: ["Simulation results on a cost model for Job durations, frozen November 2026", "No part was placed twice in any run"] },
		{ id: "conflict-res",      layer: "swarm", label: "Conflict Resolution",     summary: "Resolves competing claims and placement conflicts.",
		  detail: "Claims are optimistic. When two workers claim the same Job, the earlier claim wins, and a claim is trusted after 4 s. A holder renews its lease every 2 s; peers re-open a lease that has been silent for 10 s, and a holder that hears nobody for 6 s stops itself.",
		  notes: ["Events can be applied twice safely and are applied in one agreed order, so every copy of the graph converges", "When the overhead camera disagrees with a worker's report, the camera wins"] },
		{ id: "negotiation",       layer: "swarm", label: "Local Negotiation",       summary: "Peer-to-peer negotiation between nearby robots.",
		  detail: "Some Jobs need more than one robot. The lead robot broadcasts a request for help, idle peers answer with their travel cost, and the lead awards the work to the cheapest. Ties go to the lower worker number.",
		  notes: ["The protocol is built", "Planned navigation for the helper's trip is still a proposal"] },
		{ id: "decentralized-comms",layer: "swarm", label: "Decentralized Comms",    summary: "Minimal-broadcast communication substrate.",
		  detail: "Workers, the Foreman and the operator tool are peers on a publish-subscribe bus with no broker in the middle. A Job takes about two events: one when it is claimed, one when it is complete or released.",
		  notes: ["In simulation against a centralized baseline: 5–14% fewer messages, but 3.1–4.1× more bytes, mostly from copying the build plan to every robot", "Lasting facts are sent reliably and kept for late joiners; frequent updates are best effort", "Clocks are kept in sub-second sync so leases agree"] },

		// Layer 3 — Robot Autonomy
		{ id: "navigation",        layer: "autonomy", label: "Navigation",           summary: "Plans and follows routes through the arena.",
		  detail: "Each robot plans its own route and responds to obstacles and crowding itself; there is no traffic controller. The drive base gets the robot close, and the camera on the arm handles the fine placement.",
		  notes: ["Differential-drive base", "Proposed: drive to a pose, with markers in the arena correcting the position"] },
		{ id: "localization",      layer: "autonomy", label: "Localization",         summary: "Estimates each robot's pose in the arena.",
		  detail: "The base driver counts wheel encoder ticks for odometry; it is built and running on the first robot. Proposed next: fuse the odometry with the inertial sensor, and correct drift with fiducial markers the wrist camera sees.",
		  notes: ["Poses are in arena metres", "Proposed: a disagreement between wheels and gyro flags wheel slip"] },
		{ id: "slam",              layer: "autonomy", label: "SLAM",                 summary: "Builds and maintains a map while localizing.",
		  detail: "Not part of the current design. The arena is known and marked, so robots localize against fixed markers instead of building a map. Visual SLAM is listed only as one option for robots that travel to help a peer." },
		{ id: "manipulation",      layer: "autonomy", label: "Manipulation",         summary: "Grasps, transports, and places bricks.",
		  detail: "A pick-and-place arm with a camera in the hand. Picking is one reusable routine: search the pile, locate the part, approach, grasp, lift, then confirm the grasp, and locate it again if the grasp failed. The real arm's joints and reach are still undecided.",
		  notes: ["The simulated arm has four rotary joints with analytic inverse kinematics", "Pins go in with a force-limited push, retried up to three times before the Job is released"] },
		{ id: "path-planning",     layer: "autonomy", label: "Path Planning",        summary: "Computes collision-free motion to targets.",
		  detail: "In simulation the arm follows smooth trajectories from analytic inverse kinematics. For the base, a planner over a 2D map of obstacles and finished structure is proposed.",
		  notes: ["Joint-limit checks are not built yet"] },
		{ id: "obstacle-avoidance",layer: "autonomy", label: "Obstacle Avoidance",   summary: "Reacts to dynamic obstacles and other robots.",
		  detail: "By design every robot avoids obstacles and other robots on its own, rerouting locally, with no global traffic control. On the hardware this is still to be built." },

		// Layer 4 — Hardware
		{ id: "jetson",            layer: "hardware", label: "Onboard AI Compute",   summary: "Octa-core Linux processor with an NPU of up to 40 TOPS, beside a real-time microcontroller.",
		  detail: "One board per robot, in two halves. The Linux side runs the robot software and perception. The microcontroller owns timing and the safe state. They talk over a USB link watched by a 250 ms watchdog.",
		  notes: ["Linux handles anything that can tolerate a late answer; the microcontroller handles everything that can't", "If the link goes quiet, the motors stop until Linux enables them again"] },
		{ id: "cameras",           layer: "hardware", label: "Cameras",             summary: "Vision sensors for perception and inspection.",
		  detail: "Proposed: a wrist camera module of our own, with global-shutter USB cameras, strobed lights and a time-of-flight sensor, triggered by the microcontroller and built in three gated stages. An overhead camera watches the whole arena for the Foreman.",
		  notes: ["The wrist cameras also see the navigation markers", "An off-the-shelf depth camera is the fallback; a mast camera is optional"] },
		{ id: "actuators",         layer: "hardware", label: "Actuators",           summary: "Drive the base and the arm joints.",
		  detail: "The base is a differential drive with wheel encoders, held by a 100 Hz control loop on the microcontroller. The arm's actuators are undecided: smart servos on USB, or stepper motors driven by the microcontroller, chosen at the arm design gate.",
		  notes: ["Any fault latches the drive off until it is enabled again"] },
		{ id: "grippers",          layer: "hardware", label: "Grippers",            summary: "End effector for handling brick geometries.",
		  detail: "The worker relies on a compliant, force-limited gripper to seat bricks, because a light base tends to push itself back rather than press a brick down. A converted 3D printer serves as a testbed for the gripping tip: it has stacked a 2×2 brick on a 2×2 brick.",
		  notes: ["The testbed also labels its own camera frames for training"] },
		{ id: "power",             layer: "hardware", label: "Power",               summary: "Onboard power and energy budget.",
		  detail: "Proposed: one battery per robot, a main fuse, a main switch and a single ground point, with the board running from pack voltage. The main switch is the hard cut; the motor driver's sleep line is the stop.",
		  notes: ["The battery isn't chosen yet"] },
		{ id: "sensors",           layer: "hardware", label: "Sensors",            summary: "Proprioceptive and environmental sensing.",
		  detail: "Wheel encoders and an inertial sensor for motion, and a time-of-flight sensor in the proposed wrist module. A ring of status lights shows each robot's state; it only displays and has no say over the robot." },
		{ id: "networking",        layer: "hardware", label: "Networking",         summary: "Links workers for decentralized coordination.",
		  detail: "Each robot's board has Wi-Fi 6, and the swarm's publish-subscribe bus runs over it, peer to peer, with no server to fail. Robots are set up from templates; re-provisioning one takes about 161 s." },

		// Layer 5 — Simulation & Training
		{ id: "isaac-sim",         layer: "simulation", label: "Physics Simulation", summary: "Physics simulation for swarm behavior.",
		  detail: "The coordination research ran in a robotics physics simulator, on the same robot software and message bus as the hardware, with repeatable trials and injected failures.",
		  notes: ["With one of four robots, or two of six, lost mid-build, every build still finished; the worst case took 1.16× the survivors-only time", "A photoreal simulator for perception data is deferred until a GPU upgrade"] },
		{ id: "blender",           layer: "simulation", label: "Scene Rendering",   summary: "Asset and scene authoring for synthetic data.",
		  detail: "A 3D renderer produces synthetic images of bricks with perfect labels, as part of the offline data pipeline. It never runs on the robots." },
		{ id: "digital-twins",     layer: "simulation", label: "Digital Twins",     summary: "Virtual replicas of the robots and arena.",
		  detail: "The twin is the merged current state of every robot's copy of the graph, kept fresh by events. A slower sweep of the overhead camera re-opens parts that are missing or have drifted, and never holds up a placement.",
		  notes: ["In simulation, a part knocked off after placement was re-opened and rebuilt 6.9 mm from target, within a 30 mm tolerance"] },
		{ id: "synthetic-data",    layer: "simulation", label: "Synthetic Data",    summary: "Generated datasets for perception training.",
		  detail: "An offline data builder takes in brick data and camera sessions, renders synthetic training images and fine-tunes the vision models. The current part detector, version 5, came from it; running it on the robot's NPU is proposed.",
		  notes: ["A per-brick physics dictionary records geometry, mass, connections and grasp points", "Physical capture sessions come next"] },
		{ id: "rl-envs",           layer: "simulation", label: "RL Environments",   summary: "Training environments for learned policies.",
		  detail: "Not part of the current design. Robots run programmed Recipes as behavior trees rather than learned policies; learned robot policies are listed as future work." }
	],

	// --- Edges: primary command flow (down) + feedback (up), kept legible. ---
	// kind: "command" (downward task flow) | "feedback" (upward) | "train" (sim → autonomy)
	edges: [
		{ source: "mission",    target: "swarm",      kind: "command", label: "tasks" },
		{ source: "swarm",      target: "autonomy",   kind: "command", label: "assignments" },
		{ source: "autonomy",   target: "hardware",   kind: "command", label: "actuation" },
		{ source: "hardware",   target: "autonomy",   kind: "feedback", label: "sensing" },
		{ source: "autonomy",   target: "swarm",      kind: "feedback", label: "status" },
		{ source: "swarm",      target: "mission",    kind: "feedback", label: "progress" },
		{ source: "simulation", target: "autonomy",   kind: "train",   label: "trained models" },
		{ source: "autonomy",   target: "simulation", kind: "feedback", label: "telemetry" }
	]
};
