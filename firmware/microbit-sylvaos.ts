/**
 * SylvaOS firmware for BBC micro:bit V2 + SparkFun gator:bit v2 + gator:soil.
 *
 * Wiring:
 *   gator:soil SIG -> P0 (analog), PWR -> P1 (switched 3.3 V), GND -> GND
 *   Pump 1 driver input -> P8; Pump 2 driver input -> P16
 *
 * IMPORTANT: P8/P16 are logic outputs only. Drive each pump through a suitable
 * transistor/MOSFET or motor-driver channel with a separate pump supply, flyback
 * protection, and common ground. Never power a pump directly from a micro:bit pin.
 * The gator:soil is briefly powered for each sample to reduce probe corrosion.
 *
 * USB serial protocol: 115200 baud, newline-terminated commands and replies.
 * input.lightLevel() is the micro:bit's raw 0-255 light level, not calibrated lux.
 */

const SOIL_SIGNAL_PIN = AnalogPin.P0
const SOIL_POWER_PIN = DigitalPin.P1
const PUMP_1_PIN = DigitalPin.P8
const PUMP_2_PIN = DigitalPin.P16

const SOIL_POWER_SETTLE_MS = 10
const TELEMETRY_PERIOD_MS = 1500
const WATER_PULSE_MS = 3500
const AUTO_WATER_COOLDOWN_MS = 30000
const SATURATION_LOCKOUT = 780

let moisture = 0
let temperature = 0
let ambientLight = 0
let threshold = 420
let autoMode = false
let growLightOn = false
let waterCount = 0

let sensorReady = false
let watering = false
let wateringStartedAt = 0
let lastWaterCycleAt = 0
let lastTelemetryAt = 0
let displayNeedsUpdate = true

function sampleSoilMoisture(): number {
    pins.digitalWritePin(SOIL_POWER_PIN, 1)
    basic.pause(SOIL_POWER_SETTLE_MS)
    const reading = pins.analogReadPin(SOIL_SIGNAL_PIN)
    pins.digitalWritePin(SOIL_POWER_PIN, 0)
    return reading
}

function beginWatering(): void {
    if (!sensorReady || moisture > SATURATION_LOCKOUT) {
        serial.writeLine("ACK:LOCKOUT")
        return
    }
    if (watering) {
        serial.writeLine("ACK:BUSY")
        return
    }

    watering = true
    wateringStartedAt = input.runningTime()
    pins.digitalWritePin(PUMP_1_PIN, 1)
    pins.digitalWritePin(PUMP_2_PIN, 1)
    serial.writeLine("EVENT:WATER_START")
}

function finishWatering(): void {
    pins.digitalWritePin(PUMP_1_PIN, 0)
    pins.digitalWritePin(PUMP_2_PIN, 0)
    watering = false
    waterCount += 1
    lastWaterCycleAt = input.runningTime()
    displayNeedsUpdate = true
    serial.writeLine("EVENT:WATER_STOP")
}

function handleCommand(command: string): void {
    if (command == "WATER_NOW") {
        beginWatering()
        return
    }

    if (command.indexOf("THRESH:") == 0) {
        const requested = parseInt(command.substr(7))
        if (isNaN(requested)) {
            serial.writeLine("ACK:THRESH:INVALID")
            return
        }
        threshold = Math.max(150, Math.min(850, requested))
        serial.writeLine("ACK:THRESH:" + threshold)
        return
    }

    if (command == "MODE:AUTO") {
        autoMode = true
        serial.writeLine("ACK:MODE:AUTO")
        return
    }

    if (command == "MODE:MANUAL") {
        autoMode = false
        serial.writeLine("ACK:MODE:MANUAL")
        return
    }

    if (command == "GROW:ON") {
        growLightOn = true
        displayNeedsUpdate = true
        serial.writeLine("ACK:GROW:ON")
        return
    }

    if (command == "GROW:OFF") {
        growLightOn = false
        displayNeedsUpdate = true
        serial.writeLine("ACK:GROW:OFF")
        return
    }

    if (command.length > 0) {
        serial.writeLine("ACK:UNKNOWN")
    }
}

// Keep Web Serial on USB at the baud rate expected by app.js.
serial.redirectToUSB()
serial.setBaudRate(BaudRate.BaudRate115200)

// Ensure motor-driver inputs and the soil probe supply start off safely.
pins.digitalWritePin(PUMP_1_PIN, 0)
pins.digitalWritePin(PUMP_2_PIN, 0)
pins.digitalWritePin(SOIL_POWER_PIN, 0)

serial.onDataReceived(serial.delimiters(Delimiters.NewLine), function () {
    const command = serial.readUntil(serial.delimiters(Delimiters.NewLine)).trim()
    handleCommand(command)
})

// Sensor/telemetry and autonomous watering service.
basic.forever(function () {
    const now = input.runningTime()

    if (watering && now - wateringStartedAt >= WATER_PULSE_MS) {
        finishWatering()
    }

    if (now - lastTelemetryAt >= TELEMETRY_PERIOD_MS) {
        moisture = sampleSoilMoisture()
        temperature = input.temperature()
        ambientLight = input.lightLevel()
        sensorReady = true
        lastTelemetryAt = input.runningTime()

        serial.writeLine(
            "DATA:" + moisture + "," + temperature + "," + ambientLight + "," + threshold + "," + (autoMode ? "1" : "0")
        )
    }

    if (
        sensorReady &&
        autoMode &&
        !watering &&
        moisture < threshold &&
        moisture <= SATURATION_LOCKOUT &&
        now - lastWaterCycleAt >= AUTO_WATER_COOLDOWN_MS
    ) {
        beginWatering()
    }

    basic.pause(20)
})

// Keep the telemetry loop responsive while the matrix scrolls the water count.
basic.forever(function () {
    if (displayNeedsUpdate) {
        displayNeedsUpdate = false
        basic.showNumber(waterCount, 80)
        if (growLightOn) {
            led.plot(4, 0)
        } else {
            led.unplot(4, 0)
        }
    }
    basic.pause(20)
})
