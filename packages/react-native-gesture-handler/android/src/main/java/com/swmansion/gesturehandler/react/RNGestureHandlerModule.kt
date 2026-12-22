package com.swmansion.gesturehandler.react

import com.facebook.jni.HybridData
import com.facebook.proguard.annotations.DoNotStrip
import com.facebook.react.bridge.JSApplicationIllegalArgumentException
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.turbomodule.core.interfaces.BindingsInstallerHolder
import com.facebook.react.turbomodule.core.interfaces.TurboModuleWithJSIBindings
import com.facebook.soloader.SoLoader
import com.swmansion.gesturehandler.NativeRNGestureHandlerModuleSpec
import com.swmansion.gesturehandler.core.GestureHandler
import com.swmansion.gesturehandler.react.events.RNGestureHandlerEventDispatcher
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap

@ReactModule(name = RNGestureHandlerModule.NAME)
class RNGestureHandlerModule(reactContext: ReactApplicationContext?) :
  NativeRNGestureHandlerModuleSpec(reactContext),
  TurboModuleWithJSIBindings {

  private val moduleId = nextModuleId++
  private val eventDispatcher = RNGestureHandlerEventDispatcher(reactApplicationContext)
  private val interactionManager = RNGestureHandlerInteractionManager()
  private val roots: MutableList<RNGestureHandlerRootHelper> = ArrayList()

  @DoNotStrip
  @Suppress("unused")
  private var mHybridData: HybridData = initHybrid()
  private var uiRuntimeDecorated = false
  private val registry: RNGestureHandlerRegistry
    get() = registries[moduleId]!!

  init {
    registries[moduleId] = RNGestureHandlerRegistry()
    modules[moduleId] = WeakReference(this)
  }

  override fun getName() = NAME

  private fun <T : GestureHandler> createGestureHandlerHelper(
    handlerName: String,
    handlerTag: Int,
    config: ReadableMap,
  ) {
    if (registry.getHandler(handlerTag) !== null) {
      throw IllegalStateException(
        "Handler with tag $handlerTag already exists. Please ensure that no Gesture instance is used across multiple GestureDetectors.",
      )
    }

    val handlerFactory = RNGestureHandlerFactoryUtil.findFactoryForName<T>(handlerName)
      ?: throw JSApplicationIllegalArgumentException("Invalid handler name $handlerName")

    val handler = handlerFactory.create(reactApplicationContext, handlerTag)
    handler.onTouchEventListener = eventDispatcher
    registry.registerHandler(handler)
    interactionManager.configureInteractions(handler, config)
    handlerFactory.setConfig(handler, config)
  }

  @ReactMethod
  override fun createGestureHandler(handlerName: String, handlerTagDouble: Double, config: ReadableMap) {
    val handlerTag = handlerTagDouble.toInt()

    createGestureHandlerHelper<GestureHandler>(handlerName, handlerTag, config)
  }

  @ReactMethod
  override fun attachGestureHandler(handlerTagDouble: Double, viewTagDouble: Double, actionTypeDouble: Double) {
    val handlerTag = handlerTagDouble.toInt()
    val viewTag = viewTagDouble.toInt()
    val actionType = actionTypeDouble.toInt()
    // We don't have to handle view flattening in any special way since handlers are stored as
    // a map: viewTag -> [handler]. If the view with attached handlers was to be flattened
    // then that viewTag simply wouldn't be visited when traversing the view hierarchy in the
    // Orchestrator effectively ignoring all handlers attached to flattened views.
    if (!registry.attachHandlerToView(handlerTag, viewTag, actionType)) {
      throw JSApplicationIllegalArgumentException("Handler with tag $handlerTag does not exists")
    }
  }

  // Module methods run on the native modules thread, while events are dispatched on the UI thread.
  // Updating an existing handler there would let an event observe a partially applied update, e.g.
  // the defaults `setConfig` restores before it applies the new config. Always post, so that updates
  // are applied in the order they were sent.
  private fun updateHandlerOnUiThread(handlerTag: Int, update: (GestureHandler) -> Unit) {
    val registry = registry
    val handler = registry.getHandler(handlerTag) ?: return

    UiThreadUtil.runOnUiThread {
      // The handler may have been dropped, or replaced by a new one with the same tag, in the meantime.
      if (registry.getHandler(handlerTag) === handler) {
        update(handler)
      }
    }
  }

  @ReactMethod
  override fun setGestureHandlerConfig(handlerTagDouble: Double, config: ReadableMap) {
    updateHandlerOnUiThread(handlerTagDouble.toInt()) { handler ->
      RNGestureHandlerFactoryUtil.findFactoryForHandler<GestureHandler>(handler)?.setConfig(handler, config)
    }
  }

  @ReactMethod
  override fun updateGestureHandlerConfig(handlerTagDouble: Double, config: ReadableMap) {
    updateHandlerOnUiThread(handlerTagDouble.toInt()) { handler ->
      RNGestureHandlerFactoryUtil.findFactoryForHandler<GestureHandler>(handler)?.updateConfig(handler, config)
    }
  }

  @ReactMethod
  override fun configureRelations(handlerTagDouble: Double, relations: ReadableMap) {
    val handlerTag = handlerTagDouble.toInt()

    updateHandlerOnUiThread(handlerTag) { handler ->
      interactionManager.dropRelationsForHandlerWithTag(handlerTag)
      interactionManager.configureInteractions(handler, relations)
    }
  }

  @ReactMethod
  override fun dropGestureHandler(handlerTagDouble: Double) {
    val handlerTag = handlerTagDouble.toInt()
    interactionManager.dropRelationsForHandlerWithTag(handlerTag)
    registry.dropHandler(handlerTag)
  }

  @ReactMethod
  override fun flushOperations() = Unit

  @ReactMethod
  override fun installUIRuntimeBindings(): Boolean {
    if (!uiRuntimeDecorated) {
      uiRuntimeDecorated = installUIRuntimeBindingsNative()
    }

    return uiRuntimeDecorated
  }

  @DoNotStrip
  @Suppress("unused")
  fun setGestureHandlerState(handlerTag: Int, newState: Int) {
    if (UiThreadUtil.isOnUiThread()) {
      setGestureStateSync(handlerTag, newState)
    } else {
      UiThreadUtil.runOnUiThread {
        setGestureStateSync(handlerTag, newState)
      }
    }
  }

  private fun setGestureStateSync(handlerTag: Int, newState: Int) {
    UiThreadUtil.assertOnUiThread()

    registry.getHandler(handlerTag)?.let { handler ->
      if (handler.state == GestureHandler.STATE_UNDETERMINED && !handler.hasTrackedPointers) {
        return
      }

      if (newState == GestureHandler.STATE_ACTIVE) {
        // The first touch event reaches JS before the handler begins, so a handler
        // that already tracks a pointer may still be UNDETERMINED here.
        if (handler.hasTrackedPointers && handler.state == GestureHandler.STATE_UNDETERMINED) {
          handler.begin()
        }

        if (handler.state != GestureHandler.STATE_BEGAN) {
          return
        }
      }

      when (newState) {
        GestureHandler.STATE_ACTIVE -> handler.activate(force = true)
        GestureHandler.STATE_BEGAN -> handler.begin()
        GestureHandler.STATE_END -> handler.end()
        GestureHandler.STATE_FAILED -> handler.fail()
        GestureHandler.STATE_CANCELLED -> handler.cancel()
      }
    }
  }

  private external fun initHybrid(): HybridData
  private external fun getBindingsInstallerCxx(): BindingsInstallerHolder
  private external fun installUIRuntimeBindingsNative(): Boolean
  private external fun invalidateNative(): Unit

  override fun getBindingsInstaller() = getBindingsInstallerCxx()

  @ReactMethod(isBlockingSynchronousMethod = true)
  override fun getModuleId(): Double = moduleId.toDouble()

  override fun invalidate() {
    registry.dropAllHandlers()
    interactionManager.reset()
    synchronized(roots) {
      while (roots.isNotEmpty()) {
        val sizeBefore: Int = roots.size
        val root: RNGestureHandlerRootHelper = roots[0]
        root.tearDown()

        assert(roots.size < sizeBefore) {
          "Expected root helper to get unregistered while tearing down"
        }
      }
    }
    registries.remove(moduleId)
    modules.remove(moduleId)
    invalidateNative()
    super.invalidate()
  }

  fun registerRootHelper(root: RNGestureHandlerRootHelper) {
    synchronized(roots) {
      assert(root !in roots) { "Root helper$root already registered" }
      roots.add(root)
    }
  }

  fun unregisterRootHelper(root: RNGestureHandlerRootHelper) {
    synchronized(roots) { roots.remove(root) }
  }

  companion object {
    const val NAME = "RNGestureHandlerModule"

    private var nextModuleId = 0
    val registries: MutableMap<Int, RNGestureHandlerRegistry> = mutableMapOf()

    private val modules: MutableMap<Int, WeakReference<RNGestureHandlerModule>> = ConcurrentHashMap()

    fun getModule(moduleId: Int): RNGestureHandlerModule? {
      val module = modules[moduleId]?.get()

      if (module == null) {
        // Either the module was never registered, or it was collected without `invalidate`
        // running — drop the dangling reference so the maps don't grow across reloads.
        modules.remove(moduleId)
        registries.remove(moduleId)
      }

      return module
    }

    init {
      SoLoader.loadLibrary("gesturehandler")
    }
  }
}
