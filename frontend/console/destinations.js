(function(){
 'use strict';
 window.ConsoleDestinations=[
    ['Spectator','Observed raids and planet activity','#spectator'],['Cluster','Shared hashing, proofs and contributions','#cluster'],['Decks','Saved workspaces and sections','#decks'],['Armada','Manage Replicants and cohort Behaviours','#armada'],['Energy','Review supply, demand and distribution','#energy'],['Energy production','Extraction and refining across accounts','#energy/production'],['Infusions','Alpha holdings and reactor generation','#energy/infusions'],['Energy market','Offers and existing agreements','#energy/market'],['Guild members','Membership and leadership controls','#guild'],['Guild defence','Rallies and published plans','#guild/defence'],['Comms','Rooms, replies and shared objects','#comms'],['Growth telemetry','AARRR stages and retention cohorts','#lab'],['Operations','Order health and transaction attempts','#lab/operations'],['Data lookup','Find players and inspect objects','#lab/lookup'],['Network','Connectivity and request diagnostics','#lab/network'],['Sound','Mixer, cues and audio files','#lab/sound'],['Sound trace','Captured cues and silent reasons','#lab/trace'],
    ['Orders','Inspect Orders, activity and revisions','#armada/orders'],['Replication controls','Capacity, limits and Behaviour weights','#armada/replication']
 ].map(([label,description,hash])=>({label,description,hash}));
})();
