package it.duemilanet.visx

import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
