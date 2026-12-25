[out:json][timeout:90];area["de:amtlicher_gemeindeschluessel"="06412000"]["admin_level"="6"]->.city;rel(area.city)["boundary"="administrative"]["admin_level"~"^(9|10|11)$"];out geom;
