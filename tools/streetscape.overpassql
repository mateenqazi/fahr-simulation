[out:json][timeout:150];
area["de:amtlicher_gemeindeschluessel"="06412000"]->.a;
(
  node["highway"~"^(bus_stop|street_lamp)$"](area.a);
  node["railway"="subway_entrance"](area.a);
  node["amenity"~"^(bench|waste_basket|post_box|bicycle_parking)$"](area.a);
);
out body;
