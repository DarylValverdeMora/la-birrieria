/*
  La Birrieria — contenido editable del sitio.
  Todo dato pendiente de confirmar con el dueño lleva la marca [PLACEHOLDER].
  Precios tomados del menú impreso (noviembre 2026).
*/
window.LB = {
  // Supabase: guarda cada pedido con su número antes de abrir WhatsApp.
  // La publishable key es pública por diseño; la seguridad está en las reglas de la base.
  supabase: {
    url: "https://tolixjvpurwjnanmfxge.supabase.co",
    key: "sb_publishable_VkQesTffEvYoJMV42RAK6g_DorUIi3G",
  },

  negocio: {
    nombre: "La Birrieria",
    slogan: "Lo mejor de la birria",
    ciudad: "Turrialba, Cartago",
    // Número del menú ("Servicio exprés 7151-2453").
    // [PLACEHOLDER] Confirmar que este número recibe WhatsApp.
    whatsapp: "50671512453",
    telefonoVisible: "7151-2453",
    instagram: "labirrieria__",
    facebook: "", // [PLACEHOLDER] usuario de Facebook, si tienen
    tiktok: "", // [PLACEHOLDER] usuario de TikTok, si tienen
    direccion: "Frente al parquecito de La Dominica, Turrialba",
    mapsUrl: "https://www.google.com/maps/search/?api=1&query=9.910777,-83.689678",
    // Punto exacto del local. Es también el punto de partida de "Cómo llegar" en el panel; si cambia, cambiar también mapsUrl.
    coords: { lat: 9.910777, lng: -83.689678 },
    // Si cambia el horario, cambiarlo también en supabase/horario.sql: la base rechaza pedidos web fuera de estas horas.
    horario: { abre: 11, cierra: 23, texto: "Todos los días · 11:00 a.m. – 11:00 p.m." },
    expres: "El costo del servicio exprés se confirma por WhatsApp según tu zona.", // sin zonas ni tarifas fijas por ahora
    pagos: "Efectivo, SINPE Móvil y tarjeta",
    // Número que recibe SINPE y a nombre de quién sale. Si queda vacío, la página manda a pedirlo por WhatsApp.
    sinpe: { numero: "7151-2453", titular: "Kendal Daniel Rojas Rojas" },
  },

  // Fotos tomadas del Instagram del negocio (el dueño dio permiso de uso).
  favoritos: [
    {
      id: "birriatacos", img: "assets/fav-birriatacos.webp", nombre: "Birriatacos",
      texto: "Tortilla de maíz, birria de res o pollo a la plancha, queso mozzarella y acompañamientos.",
      desde: 2900, variante: "3 ×", boton: "3 tacos", w: 900, h: 1320,
    },
    {
      id: "birriaramen", img: "assets/fav-birriaramen.webp", nombre: "Birriaramen",
      texto: "La fusión perfecta: ramen en consomé de birria con queso, cebolla y culantro.",
      desde: 3500, w: 900, h: 675,
    },
    {
      id: "burripizza", img: "assets/fav-burripizza.webp", nombre: "Burripizza",
      texto: "Burrito de gran tamaño gratinado con pepperoni. Incluye papas y salsa.",
      desde: 5500, w: 913, h: 685,
    },
    {
      id: "mini-burgers", img: "assets/fav-mini-burgers.webp", nombre: "4 Mini Burgers",
      texto: "Dos de pollo tipo Crispy Burger y dos de carne tipo Beast Burger, con salsas de la casa.",
      desde: 5990, w: 720, h: 720,
    },
  ],

  // foto: la del producto; fotos: una por tamaño. Opcionales y cuadradas; se preparan y se agregan con scripts/foto.py.
  menu: [
    {
      id: "birriatacos-cat", titulo: "Birriatacos",
      nota: "Tortilla de maíz, birria de res o pollo a la plancha, queso mozzarella y acompañamientos. Adiciona papas por ₡990.",
      items: [
        { id: "birriatacos", foto: "assets/menu/birriatacos-3.webp", nombre: "Birriatacos", desc: "Birria de res y queso mozzarella en tortilla de maíz, con consomé de birria, cebolla y cilantro en tacita y salsas de la casa.", variantes: [
          ["3 ×", 2900], ["4 ×", 3700], ["6 ×", 5500], ["8 ×", 7000], ["10 ×", 8500], ["12 ×", 9900] ] },
        { id: "tacos-pollo", foto: "assets/menu/tacos-pollo.webp", nombre: "Tacos de pollo", desc: "Tacos de pollo en tortilla de maíz, con queso mozzarella y acompañamientos.", variantes: [
          ["3 ×", 2900], ["4 ×", 3700], ["6 ×", 5500], ["8 ×", 7000], ["10 ×", 8500], ["12 ×", 9900] ] },
        { id: "papas-tacos", nombre: "Adicionar papas", precio: 990 },
      ],
    },
    {
      id: "quesabirrias", titulo: "Quesabirrias o Quesacrispys",
      nota: "Tortilla de trigo, birria de res o pollo crispy, queso mozzarella y acompañamientos. Adiciona papas por ₡990.",
      items: [
        { id: "quesabirrias", foto: "assets/menu/quesabirrias.webp", nombre: "Quesabirrias", desc: "Tortillas de trigo con birria de res y queso mozzarella, con consomé de birria, cebolla, cilantro, limón y salsas de la casa.", variantes: [
          ["4 ×", 2800], ["6 ×", 3800], ["8 ×", 4800], ["10 ×", 5800] ] },
        { id: "quesacrispys", foto: "assets/menu/quesacrispys.webp", nombre: "Quesacrispys", desc: "Tortillas de trigo con pollo y queso mozzarella, con consomé de birria, cebolla, cilantro, limón y salsas de la casa.", variantes: [
          ["4 ×", 2800], ["6 ×", 3800], ["8 ×", 4800], ["10 ×", 5800] ] },
        { id: "papas-quesas", nombre: "Adicionar papas", precio: 990 },
      ],
    },
    {
      id: "antojos", titulo: "Antojos con birria",
      items: [
        { id: "birriaramen", foto: "assets/menu/birriaramen.webp", nombre: "Birriaramen", desc: "Fideos tipo ramen cocidos en nuestro consomé, con birria de res y queso mozzarella. Lleva cebolla, cilantro, limón y salsa en tacita.", precio: 3500 },
        { id: "platanos-goat", foto: "assets/menu/platanos-goat.webp", nombre: "Plátanos GOAT", desc: "Plátanos tostados con frijoles molidos de la casa, birria, mozzarella y salsas de la casa. Elegí el topping: ensalada de repollo, pico de gallo o guacamole.", precio: 3500 },
        { id: "birriaempanada", foto: "assets/menu/birriaempanada.webp", nombre: "Birriaempanada", desc: "Empanada rellena de birria de res y queso mozzarella, con papas, consomé de birria, salsa de la casa y salsita picante.", precio: 3500 },
        { id: "birriarice", foto: "assets/menu/birriarice.webp", nombre: "Birriarice", desc: "Arroz con birria y lomito de res. Incluye 2 acompañamientos a escoger: papas, guacamole, frijoles, ensalada, salsas, consomé de birria o tortilla chips.", precio: 3500 },
        { id: "birriapatacones", foto: "assets/menu/birriapatacones.webp", nombre: "Birriapatacones", desc: "Canastas de patacón sobre chips de plátano, rellenas de birria, frijoles y queso mozzarella, con guacamole, pico de gallo, coleslaw y salsas de la casa.", precio: 4200 },
      ],
    },
    {
      id: "burritos", titulo: "Burritos y wraps",
      nota: "De gran tamaño, incluyen papas y salsa como acompañamiento.",
      items: [
        { id: "quesasteak", foto: "assets/menu/quesasteak.webp", nombre: "Quesasteak", desc: "4 quesadillas con lomito de res, queso mozzarella y salsa de queso, con papitas y más salsa de queso para acompañar.", precio: 4500 },
        { id: "burribirria", foto: "assets/menu/burribirria.webp", nombre: "Burribirria", desc: "Burrito con cobertura de mozzarella, relleno de birria, queso, guacamole, papas y salsa. Con papas y salsa en tacita.", precio: 5000 },
        { id: "burritico", foto: "assets/menu/burritico.webp", nombre: "Burritico", desc: "Burrito grande con birria, mozzarella, guacamole, pico de gallo, lechuga, salsa de queso y salsas de la casa. Con papas y salsa.", precio: 5000 },
        { id: "burricrispy", foto: "assets/menu/burricrispy.webp", nombre: "Burricrispy", desc: "Burrito grande con nuggets, papas, guacamole, mozzarella y mostaza miel, sellado a la plancha con costra de mozzarella y bacon.", precio: 5500 },
        { id: "burripizza", foto: "assets/menu/burripizza.webp", nombre: "Burripizza", desc: "Burrito grande con birria, mozzarella, salami, pepperoni, tocineta, papas a la francesa y salsa pizza.", precio: 5500 },
        { id: "chimichanga", foto: "assets/menu/chimichanga.webp", nombre: "Chimichanga", desc: "Burrito grande frito, relleno de birria de res, mozzarella, frijoles molidos y salsas de la casa, con pico de gallo, guacamole y papas.", precio: 5900 },
        { id: "supreme-wrap", foto: "assets/menu/supreme-wrap.webp", nombre: "Supreme Wrap", desc: "Wrap grande con birria de res, mozzarella, lechuga, pico de gallo, tortilla chips, guacamole, frijoles, salsa de queso y salsas de la casa. Con papas y salsa.", precio: 5900 },
      ],
    },
    {
      id: "sandwich", titulo: "Sándwich y hamburguesas",
      nota: "De gran tamaño, incluyen papas y salsa como acompañamiento.",
      items: [
        { id: "birriadogs", foto: "assets/menu/birriadogs.webp", nombre: "Birriadogs", desc: "Dos perros calientes en pan brioche con salchicha ahumada y dos toppings a escoger: guacamole, pico de gallo, coleslaw, birria, mozzarella, tocineta y más.", precio: 3990 },
        { id: "cheese-burger", foto: "assets/menu/cheese-burger.webp", nombre: "Cheese Burger", desc: "Torta de carne casera, tocineta, cebolla caramelizada, lechuga, tomate, pepinillos y salsa especial de la casa. Con papas y salsa.", precio: 3990 },
        { id: "torta-chivo", foto: "assets/menu/torta-chivo.webp", nombre: "Torta Chivo", desc: "Sándwich en pan ciabatta con birria de res, mozzarella, frijoles molidos, guacamole, coleslaw y papas fritas.", precio: 4700 },
        { id: "beast-burger", foto: "assets/menu/beast-burger.webp", nombre: "Beast Burger", desc: "Torta de res casera con birria, mozzarella, queso americano, bacon, salsa especial, cebolla caramelizada, espinaca y pepinillos.", precio: 5500 },
        { id: "crispy-burger", foto: "assets/menu/crispy-burger.webp", nombre: "Crispy Burger", desc: "Pollo crispy con coleslaw, mozzarella, pepinillos, tocineta, queso americano y salsa de la casa. Con papas y mostaza miel.", precio: 5500 },
        { id: "torta-milanesa", foto: "assets/menu/torta-milanesa.webp", nombre: "Torta Milanesa", desc: "Sándwich grande de pollo frito con mozzarella, tocineta y mostaza miel sobre lechuga, cebolla caramelizada, jalapeños y aguacate. Con papas y salsa.", precio: 5500 },
        { id: "mini-burgers", foto: "assets/menu/mini-burgers.webp", nombre: "4 Mini Burgers", precio: 5990,
          desc: "2 de pollo (tipo Crispy Burger) y 2 de carne (tipo Beast Burger), con salsas de la casa y papas." },
      ],
    },
    {
      id: "papas", titulo: "Papas y nachos",
      items: [
        { id: "orden-papas", foto: "assets/menu/orden-papas.webp", nombre: "Orden de papas", desc: "Bandeja de papas con dos salsas de la casa.", precio: 2000 },
        { id: "birrialdosas", foto: "assets/menu/birrialdosas.webp", nombre: "Birrialdosas", desc: "Nachos con birria, salsa de queso y salsas de la casa, con consomé en tacita y pico de gallo o guacamole a escoger.", precio: 2900 },
        { id: "nuggets-papas", foto: "assets/menu/nuggets-papas.webp", nombre: "Nuggets con papas", desc: "9 a 10 nuggets de pechuga con papas y dos salsas a escoger.", precio: 3990 },
        { id: "birriafries", foto: "assets/menu/birriafries.webp", nombre: "Birriafries", desc: "Papas a la francesa con birria de res y mozzarella, con consomé de birria, cebolla, cilantro, limón y salsa de la casa.", precio: 3990 },
        { id: "salchibirria", foto: "assets/menu/salchibirria.webp", nombre: "Salchibirria o Salchicrispy", desc: "Salchibirria: papas, salchicha, birria, salsa de queso, salsas de la casa y pico de gallo. Salchicrispy: papas, salchicha, nuggets, salsa de queso, pico de gallo y salsas de la casa.", precio: 3990 },
        { id: "papas-rancheras", foto: "assets/menu/papas-rancheras.webp", nombre: "Papas rancheras", desc: "Papas a la francesa con salsa de queso, mozzarella, carne molida, tocineta, cebollino y natilla.", precio: 4500 },
        { id: "birriafries-grandes", foto: "assets/menu/birriafries-grandes.webp", nombre: "Birriafries grandes", desc: "Porción grande de papas con birria de res, mozzarella y salsas de la casa, con consomé, cebolla, cilantro y limón.", precio: 4990 },
        { id: "papas-goat", foto: "assets/menu/papas-goat.webp", nombre: "Papas GOAT", desc: "Papas grandes con birria de res, frijoles molidos, mozzarella, cheddar, tocineta, guacamole, pico de gallo, salsas de la casa y cebollín.", precio: 6500 },
        { id: "chicken-pizza-fries", foto: "assets/menu/chicken-pizza-fries.webp", nombre: "Chicken Pizza Fries", desc: "Papas a la francesa con salsa pizza, mozzarella, cheddar, nuggets, salami, tocineta, pepperoni, salsas de la casa y cebollín.", precio: 6500 },
        { id: "big-papa-nachos", foto: "assets/menu/big-papa-nachos.webp", nombre: "Big Papa Nachos", desc: "Nachos grandes: nachos alrededor y papas al centro, con doble carne molida, tocineta, salsa de queso, lechuga, pico de gallo, salsas de la casa y natilla.", precio: 6500 },
      ],
    },
    {
      id: "combos-personales", titulo: "Combos personales",
      nota: "Incluyen refresco de 250 ml.",
      items: [
        { id: "combo-personal", foto: "assets/menu/combo-personal.webp", nombre: "Combo de personal", precio: 5500,
          desc: "2 birriatacos + 2 quesabirrias + birriafries + refresco y acompañamientos." },
        { id: "birriatacos-junior", foto: "assets/menu/birriatacos-junior.webp", nombre: "Birriatacos Junior", variantes: [["Con papas", 3500], ["Con guacamole", 3500]],
          desc: "3 birriatacos + papas o guacamole + refresco y acompañamientos." },
        { id: "quesas-junior", foto: "assets/menu/quesas-junior.webp", nombre: "Quesas Junior", precio: 3500,
          desc: "4 quesabirrias + papas + refresco y acompañamientos." },
      ],
    },
    {
      id: "compartir", titulo: "Combos para compartir",
      nota: "Para 3 a 4 personas.",
      items: [
        { id: "taquiza", foto: "assets/menu/taquiza.webp", nombre: "Taquiza", precio: 10900, desc: "14 birriatacos + papas y acompañamientos. En dos bandejas, para 3 o 4 personas." },
        { id: "combo-quesas", foto: "assets/menu/combo-quesas.webp", nombre: "Combo Quesas", precio: 11000, desc: "18 quesabirrias + papas y acompañamientos. En dos bandejas, para 3 o 4 personas." },
      ],
    },
    {
      id: "mini-menu", titulo: "Mini menú",
      nota: "Incluyen papas.",
      items: [
        { id: "mini-birriadog", foto: "assets/menu/mini-birriadog.webp", nombre: "1 Birriadog", precio: 2600 },
        { id: "nuggets-peq", foto: "assets/menu/nuggets-peq.webp", nombre: "Nuggets pequeños", desc: "4 a 5 nuggets de pechuga con papas y una salsa.", precio: 3000 },
        { id: "mini-torta-chivo", foto: "assets/menu/mini-torta-chivo.webp", nombre: "Mini Torta Chivo", desc: "Sándwich pequeño de birria de res, mozzarella, guacamole, coleslaw, frijoles molidos y salsa de la casa. Con papitas y salsa.", precio: 3500 },
        { id: "mini-torta-milanesa", foto: "assets/menu/mini-torta-milanesa.webp", nombre: "Mini Torta Milanesa", desc: "Sándwich pequeño de pollo frito con mozzarella, guacamole, cebolla a la plancha y mostaza miel. Con papitas y salsa.", precio: 3700 },
        { id: "dos-mini-burgers", foto: "assets/menu/dos-mini-burgers.webp", nombre: "Orden de 2 Mini Burgers", desc: "Dos de carne (tipo Beast Burger) o dos de pollo (tipo Crispy Burger), con salsa de la casa y papas.", precio: 3800 },
      ],
    },
    {
      id: "postres", titulo: "Postres",
      items: [
        { id: "nachito-dulces", foto: "assets/menu/nachito-dulces.webp", nombre: "Nachito dulces", desc: "Nachos de tortilla de trigo con azúcar en polvo, mermelada de fresa casera, leche condensada, chocolate y almendras.", precio: 2500 },
        { id: "sweet-quesadillas", foto: "assets/menu/sweet-quesadillas.webp", nombre: "Sweet quesadillas", desc: "3 tortillas de harina rellenas de mermelada de fresa, leche condensada, mozzarella y almendras.", precio: 2500 },
      ],
    },
    {
      id: "salsas", titulo: "Salsas de la casa",
      items: [
        { id: "consome", foto: "assets/menu/consome.webp", nombre: "Consomé de birria", precio: 400 },
        { id: "mayo-jalapeno", foto: "assets/menu/mayo-jalapeno.webp", nombre: "Mayo jalapeño", precio: 400 },
        { id: "mostaza-miel", foto: "assets/menu/mostaza-miel.webp", nombre: "Mostaza miel", precio: 400 },
        { id: "mayo-chipotle", foto: "assets/menu/mayo-chipotle.webp", nombre: "Mayo chipotle", precio: 400 },
        { id: "mayo-sriracha", foto: "assets/menu/mayo-sriracha.webp", nombre: "Mayo sriracha", precio: 400 },
        { id: "spicy-ketchup", foto: "assets/menu/spicy-ketchup.webp", nombre: "Spicy ketchup", precio: 400 },
        { id: "bbq", foto: "assets/menu/bbq.webp", nombre: "BBQ", precio: 400 },
      ],
    },
    {
      id: "adicionales", titulo: "Adicionales",
      items: [
        { id: "guacamole", foto: "assets/menu/guacamole.webp", nombre: "Guacamole", precio: 500 },
        { id: "pico-gallo", foto: "assets/menu/pico-gallo.webp", nombre: "Pico de gallo", precio: 500 },
        { id: "ensalada-repollo", foto: "assets/menu/ensalada-repollo.webp", nombre: "Ensalada de repollo", precio: 500 },
        { id: "salsa-queso", foto: "assets/menu/salsa-queso.webp", nombre: "Salsa de queso", precio: 500 },
        { id: "frijoles", foto: "assets/menu/frijoles.webp", nombre: "Frijoles molidos", precio: 500 },
      ],
    },
    {
      id: "refrescos", titulo: "Refrescos",
      nota: "Escogé el sabor y el tamaño.",
      items: [
        { id: "coca-cola", fotos: {"250 ml": "assets/menu/coca-cola-250-ml.webp", "355 ml": "assets/menu/coca-cola-355-ml.webp", "600 ml": "assets/menu/coca-cola-600-ml.webp", "1,5 L": "assets/menu/coca-cola-1-5-l.webp"}, nombre: "Coca-Cola", variantes: [["250 ml", 400], ["355 ml", 700], ["600 ml", 1000], ["1,5 L", 1600] ] },
        { id: "coca-cola-sin-azucar", fotos: {"250 ml": "assets/menu/coca-cola-sin-azucar-250-ml.webp", "355 ml": "assets/menu/coca-cola-sin-azucar-355-ml.webp", "600 ml": "assets/menu/coca-cola-sin-azucar-600-ml.webp"}, nombre: "Coca-Cola sin azúcar", variantes: [["250 ml", 400], ["355 ml", 700], ["600 ml", 1000] ] },
        { id: "fanta-naranja", fotos: {"355 ml": "assets/menu/fanta-naranja-355-ml.webp", "600 ml": "assets/menu/fanta-naranja-600-ml.webp"}, nombre: "Fanta naranja", variantes: [["355 ml", 700], ["600 ml", 1000] ] },
        { id: "fanta-uva", fotos: {"355 ml": "assets/menu/fanta-uva-355-ml.webp", "600 ml": "assets/menu/fanta-uva-600-ml.webp"}, nombre: "Fanta uva", variantes: [["355 ml", 700], ["600 ml", 1000] ] },
        { id: "fanta-kolita", fotos: {"355 ml": "assets/menu/fanta-kolita-355-ml.webp", "600 ml": "assets/menu/fanta-kolita-600-ml.webp"}, nombre: "Fanta kolita", variantes: [["355 ml", 700], ["600 ml", 1000] ] },
        { id: "ginger-ale", fotos: {"355 ml": "assets/menu/ginger-ale-355-ml.webp", "600 ml": "assets/menu/ginger-ale-600-ml.webp"}, nombre: "Canada Dry ginger ale", variantes: [["355 ml", 700], ["600 ml", 1000] ] },
        { id: "refresco", nombre: "Refresco grande", variantes: [["2,5 L", 1800] ] },
      ],
    },
  ],
};
