#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>

// Nordic UART Service: the phone writes commands to RX and receives the sensor value as notifications on TX.
#define SERVICE_UUID "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define RX_UUID      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define TX_UUID      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"

const int LED_PIN = 23;
const int POT_PIN = 34;
const unsigned long NOTIFY_INTERVAL_MS = 1000;

BLECharacteristic *txCharacteristic;
bool deviceConnected = false;
unsigned long lastNotify = 0;

class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *server) override {
    deviceConnected = true;
    Serial.println("Phone connected");
  }

  void onDisconnect(BLEServer *server) override {
    deviceConnected = false;
    Serial.println("Phone disconnected");
    BLEDevice::startAdvertising();
  }
};

class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *characteristic) override {
    String command = characteristic->getValue();
    command.trim();
    command.toLowerCase();
    if (command == "led on") {
      digitalWrite(LED_PIN, HIGH);
      Serial.println("LED on");
    } else if (command == "led off") {
      digitalWrite(LED_PIN, LOW);
      Serial.println("LED off");
    } else {
      Serial.println("Unknown command: " + command);
    }
  }
};

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);

  BLEDevice::init("ESP32-Sim-BLE");
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  BLEService *service = server->createService(SERVICE_UUID);
  txCharacteristic = service->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  txCharacteristic->addDescriptor(new BLE2902());
  BLECharacteristic *rxCharacteristic = service->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE);
  rxCharacteristic->setCallbacks(new RxCallbacks());
  service->start();

  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  BLEDevice::startAdvertising();
  Serial.println("BLE ready: ESP32-Sim-BLE");
}

void loop() {
  if (deviceConnected && millis() - lastNotify >= NOTIFY_INTERVAL_MS) {
    lastNotify = millis();
    char text[24];
    int length = snprintf(text, sizeof(text), "pot=%d", analogRead(POT_PIN));
    txCharacteristic->setValue((uint8_t *)text, length);
    txCharacteristic->notify();
    Serial.printf("Notify: %s\r\n", text);
  }
  delay(5);
}
