[out:json][timeout:120];
area["de:amtlicher_gemeindeschluessel"="06412000"]->.a;
(way["railway"~"^(rail|tram|light_rail)$"](area.a);way["highway"="cycleway"](area.a);nwr["shop"="mall"](area.a);nwr["amenity"="university"](area.a);node["railway"="tram_stop"](area.a););out geom;
// For points.json replace the preceding selection and output with
// (node["natural"="tree"](area.a);node["highway"="traffic_signals"](area.a););out body;
