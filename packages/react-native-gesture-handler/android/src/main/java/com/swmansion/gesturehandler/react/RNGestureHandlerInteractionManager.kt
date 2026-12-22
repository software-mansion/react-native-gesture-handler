package com.swmansion.gesturehandler.react

import com.facebook.react.bridge.ReadableMap
import com.swmansion.gesturehandler.core.GestureHandler
import com.swmansion.gesturehandler.core.GestureHandlerInteractionController
import com.swmansion.gesturehandler.core.NativeViewGestureHandler
import java.util.concurrent.ConcurrentHashMap

class RNGestureHandlerInteractionManager : GestureHandlerInteractionController {
  // Written from both the native modules thread and the UI thread, read on the UI thread.
  private val waitForRelations = ConcurrentHashMap<Int, IntArray>()
  private val simultaneousRelations = ConcurrentHashMap<Int, IntArray>()
  private val blockingRelations = ConcurrentHashMap<Int, IntArray>()

  fun dropRelationsForHandlerWithTag(handlerTag: Int) {
    waitForRelations.remove(handlerTag)
    simultaneousRelations.remove(handlerTag)
    blockingRelations.remove(handlerTag)
  }

  private fun convertHandlerTagsArray(config: ReadableMap, key: String): IntArray {
    val array = config.getArray(key)!!
    return IntArray(array.size()).also {
      for (i in it.indices) {
        it[i] = array.getInt(i)
      }
    }
  }

  fun configureInteractions(handler: GestureHandler, config: ReadableMap) {
    handler.setInteractionController(this)
    if (config.hasKey(KEY_WAIT_FOR)) {
      val tags = convertHandlerTagsArray(config, KEY_WAIT_FOR)
      waitForRelations[handler.tag] = tags
    }
    if (config.hasKey(KEY_SIMULTANEOUS_HANDLERS)) {
      val tags = convertHandlerTagsArray(config, KEY_SIMULTANEOUS_HANDLERS)
      simultaneousRelations[handler.tag] = tags
    }
    if (config.hasKey(KEY_BLOCKS_HANDLERS)) {
      val tags = convertHandlerTagsArray(config, KEY_BLOCKS_HANDLERS)
      blockingRelations[handler.tag] = tags
    }
  }

  override fun shouldWaitForHandlerFailure(handler: GestureHandler, otherHandler: GestureHandler) =
    waitForRelations[handler.tag]?.any { tag -> tag == otherHandler.tag } ?: false

  override fun shouldRequireHandlerToWaitForFailure(handler: GestureHandler, otherHandler: GestureHandler) =
    blockingRelations[handler.tag]?.any { tag -> tag == otherHandler.tag } ?: false

  override fun shouldHandlerBeCancelledBy(handler: GestureHandler, otherHandler: GestureHandler): Boolean {
    if (otherHandler is NativeViewGestureHandler) {
      return !otherHandler.canBeInterruptedBy(handler)
    }

    if (otherHandler is RNGestureHandlerRootHelper.RootViewGestureHandler) {
      return true
    }

    return false
  }
  override fun shouldRecognizeSimultaneously(handler: GestureHandler, otherHandler: GestureHandler) =
    simultaneousRelations[handler.tag]?.any { tag -> tag == otherHandler.tag } ?: false

  fun reset() {
    waitForRelations.clear()
    simultaneousRelations.clear()
    blockingRelations.clear()
  }

  companion object {
    private const val KEY_WAIT_FOR = "waitFor"
    private const val KEY_SIMULTANEOUS_HANDLERS = "simultaneousHandlers"
    private const val KEY_BLOCKS_HANDLERS = "blocksHandlers"
  }
}
