[out:json][timeout:120];
area["de:amtlicher_gemeindeschluessel"="06412000"]->.a;
(
  nwr["shop"]["name"](area.a);
  nwr["amenity"~"^(cafe|restaurant|fast_food|pharmacy|bank|ice_cream)$"]["name"](area.a);
);out center;
(
  nwr["public_transport"="platform"]["tram"="yes"](area.a);
  nwr["railway"="platform"]["tram"="yes"](area.a);
);
out geom;
