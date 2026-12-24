# 🎄 Bingo Navideño Interactivo (LAN)

Bingo español de 90 bolas para jugar en familia en la **red local de casa**:
el anfitrión lleva la partida desde el PC, cada jugador usa su móvil con su
cartón, y la tele muestra la clasificación y la bola en grande.

---

## ⚡ Puesta en marcha en 1 minuto

1. **Instala Node.js** (versión LTS) desde <https://nodejs.org>.
2. **Descarga este repo**: botón verde *Code → Download ZIP* (y descomprime),
   o con Git:
   ```bash
   git clone https://github.com/GonzaloRes/bingo-navideno.git
   cd bingo-navideno
   ```
3. **Arranca el servidor**
   - Windows: doble clic en **`iniciar.bat`** (la primera vez instala solo las dependencias).
   - Mac/Linux: `npm install && npm start`
4. Abre **http://localhost:3000/admin** y entra con la contraseña **`1234`**.
5. En los móviles (misma WiFi) escanea el **QR** del panel o abre la dirección
   que muestra (ej. `http://192.168.1.35:3000`). ¡A jugar! 🎉

> La ventana negra de `iniciar.bat` es el servidor: déjala abierta mientras jugáis.

---

## 🕹️ Cómo se juega (resumen)

1. El anfitrión pulsa **«Empezar / Siguiente ronda»** y se reparten los cartones.
2. Cada jugador entra con su **nombre** desde el móvil (o escaneando el QR).
3. Cuando sale una bola de tu cartón, **brilla en dorado**: tócala rápido para
   tacharla. Si sale la siguiente bola sin tocarla, esa marca se pierde…
   ¡salvo que el anfitrión pulse **Recuento**!
4. Línea = fila completa (3 pts), Bingo = cartón completo (10 pts).
   Puntos configurables en el panel. Gana quien más sume al final del torneo.

### Pantallas

| URL | Qué es |
|---|---|
| `/` | Jugador (móvil): nombre, cartón, estadísticas propias |
| `/admin` | Anfitrión (PC): sorteo, jugadores, configuración · 🔒 contraseña |
| `/puntos` | TV: bola actual, clasificación, QR y bolas recientes |

En `/admin`, además: modo **virtual** (bombo automático) o **manual**
(cuadrícula 1–90 para un bombo físico), quitar una bola reciente si te has
equivocado, ficha de cada jugador con su cartón en tiempo real, y botones
para terminar la ronda, reiniciar el torneo o terminar el juego entero.

---

## 📶 Red local, IP y tarjetas NFC (importante)

- El servidor **detecta la IP solo** al arrancar: no hay que editar nada.
  Conecta el PC a la WiFi **antes** de arrancar y el QR del panel ya saldrá
  con la dirección correcta.
- Todos los dispositivos (PC, móviles y TV) deben estar en la **misma WiFi**.
  No hace falta internet.
- Si Windows pregunta por el firewall al primer arranque, pulsa **Permitir**
  (red privada).
- **Hotspot de Windows:** si creas tu propia WiFi con el *Punto de acceso
  móvil* de Windows, arranca con IP manual para que el QR apunte a esa red:
  `$env:BINGO_HOST_IP = "192.168.137.1"; npm start`. Y si además defines
  `BINGO_WIFI_SSID` y `BINGO_WIFI_PASSWORD`, el panel y la TV mostrarán
  también el QR para conectarse a esa WiFi (paso 1) antes del QR del bingo (paso 2).
- **Tarjetas NFC:** guardan la dirección del momento en que las grabas. Si
  cambias de casa/red, regrábalas allí con la IP que muestre el panel
  (o usa el QR, que no caduca). Truco: reserva una IP fija para el PC en el
  router y las tarjetas valdrán siempre.

## 🔒 Contraseña del anfitrión

Por defecto es **`1234`** (está en el código, porque es público). Para
cambiarla, define la variable `BINGO_ADMIN_PASSWORD` antes de arrancar:

```powershell
# Windows (PowerShell)
$env:BINGO_ADMIN_PASSWORD = "tu-clave"
npm start
```

---

## 🛠️ Si algo falla (30 segundos)

- **El móvil no carga la página:** ¿misma WiFi? Copia la dirección exacta del
  panel a mano en el navegador del móvil. Si la IP ha cambiado, el QR se
  actualiza solo al cabo de un segundo; si sigue fallando, reinicia el servidor.
- **Puerto 3000 ocupado:** cierra la otra ventana del servidor, o arranca en
  otro puerto: `$env:PORT = "3001"; npm start` y usa `http://localhost:3001/admin`.
- **Se ha cortado la partida:** el estado se guarda solo en
  `estado_partida.json`; al reiniciar, los jugadores reconectan con su nombre
  y recuperan cartón y puntos. Para empezar totalmente limpio, borra ese
  archivo antes de arrancar (o pulsa «Terminar el juego entero» en `/admin`).
- **Alguien llega tarde:** si una ronda ya ha empezado, espera en la sala
  virtual hasta que acabe y entra automáticamente en la siguiente.

## Requisitos

- Node.js 18 o superior · Sin base de datos (todo en memoria + `estado_partida.json`)

Hecho para la cena de Navidad 🎅 ¡Que os divirtáis!
